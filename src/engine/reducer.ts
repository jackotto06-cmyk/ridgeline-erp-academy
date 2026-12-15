// applyAction(state, action) -> { state, events }
// Pure: the input state is never changed. A refused action returns the original
// state with an `error`.

import type { Action, PlanningParams } from './actions';
import type { Material, MaterialView, PaymentTerms, ProductionOrder, SimEvent, SimState, StepResult, StockType } from './types';
import { MATERIAL_VIEWS } from './types';
import { clone, getMaterial, getVendor, hasView, lineTotal, nextId, round2, upgradeState } from './state';
import { chargeOrderCost, runMrp } from './processes/planning';
import { toStart } from './processes/production';
import { matchInvoice, refreshMatches } from './processes/procureToPay';
import { available, customerName, orderQty, provableQty, recordShipment, undeliveredQty } from './processes/orderToCash';

const STOCK_NAME: Record<StockType, string> = { unrestricted: 'unrestricted', quality: 'quality inspection', blocked: 'blocked' };

/** Movement type for a transfer between stock types (common ERP numbering). */
export function movementType(from: StockType, to?: StockType): string {
  if (!to) return from === 'quality' ? '553' : from === 'blocked' ? '555' : '551';
  const key = `${from}>${to}`;
  const map: Record<string, string> = {
    'quality>unrestricted': '321',
    'unrestricted>quality': '322',
    'quality>blocked': '350',
    'blocked>quality': '349',
    'blocked>unrestricted': '343',
    'unrestricted>blocked': '344',
  };
  return map[key] ?? '311';
}

/** Units in one stock type. Unrestricted excludes units already picked for deliveries. */
function stockOf(state: SimState, materialId: string, type: StockType): number {
  const r = state.inventory[materialId];
  if (!r) return 0;
  return type === 'unrestricted' ? r.onHand - r.reserved : type === 'quality' ? r.quality ?? 0 : r.blocked ?? 0;
}

function addStock(state: SimState, materialId: string, type: StockType, qty: number): void {
  const r = state.inventory[materialId];
  if (type === 'unrestricted') r.onHand += qty;
  else if (type === 'quality') r.quality = (r.quality ?? 0) + qty;
  else r.blocked = (r.blocked ?? 0) + qty;
}

const VIEW_NAME: Record<MaterialView, string> = { purchasing: 'purchasing', mrp: 'MRP', accounting: 'accounting', sales: 'sales' };
const TERMS: PaymentTerms[] = ['NET15', 'NET30', '2/10NET30'];

/** Refuse a transaction on a material whose record is missing a view it needs. */
function needView(m: Material, view: MaterialView, what: string): void {
  if (!hasView(m, view)) {
    refuse(`Material ${m.id} is not fully maintained: the ${VIEW_NAME[view]} view is missing, so ${what}. Add the view with MAT-CHANGE (SAP: MM02).`);
  }
}

/** Copy MRP view fields onto a material, checking each one. null clears a field. */
function applyPlanning(draft: SimState, m: Material, p: PlanningParams): void {
  const num = (label: string, v: number | null | undefined, key: 'safetyStock' | 'reorderPoint' | 'fixedLotSize' | 'minLotSize') => {
    if (v === undefined) return;
    if (v === null) {
      delete m[key];
      return;
    }
    if (!Number.isFinite(v) || v < 0) refuse(`${label} cannot be negative.`);
    m[key] = Math.floor(v);
  };
  if (p.mrpType !== undefined) {
    if (!['PD', 'VB', 'ND'].includes(p.mrpType)) refuse('MRP type must be PD, VB or ND.');
    m.mrpType = p.mrpType;
  }
  if (p.lotSizing !== undefined) {
    if (!['EX', 'FX'].includes(p.lotSizing)) refuse('Lot size must be EX or FX.');
    m.lotSizing = p.lotSizing;
  }
  num('Safety stock', p.safetyStock, 'safetyStock');
  num('Reorder point', p.reorderPoint, 'reorderPoint');
  num('Fixed lot size', p.fixedLotSize, 'fixedLotSize');
  num('Minimum lot size', p.minLotSize, 'minLotSize');
  if (p.preferredVendorId !== undefined) {
    if (p.preferredVendorId === null) delete m.preferredVendorId;
    else {
      const v = draft.master.vendors.find((x) => x.id === p.preferredVendorId) ?? refuse(`Vendor ${p.preferredVendorId} does not exist.`);
      if (v.prices[m.id] === undefined) refuse(`${v.name} does not sell ${m.name.toLowerCase()}s, so it cannot be the preferred vendor.`);
      m.preferredVendorId = v.id;
    }
  }
  if (m.lotSizing === 'FX' && !(m.fixedLotSize && m.fixedLotSize > 0)) refuse('Lot size FX needs a fixed lot size above zero.');
  if (m.mrpType === 'VB' && m.reorderPoint === undefined) refuse('MRP type VB (reorder point planning) needs a reorder point.');
}

/** Check the views a material record has are filled in. */
function checkViews(m: Material): void {
  if (hasView(m, 'accounting') && !(m.standardCost > 0)) refuse('The accounting view needs a standard price above zero.');
  if (m.type === 'finished' && hasView(m, 'sales') && !((m.salesPrice ?? 0) > 0)) refuse('The sales view needs a sales price above zero.');
  if (m.type === 'raw' && m.views?.sales) refuse('Raw materials are not sold, so they have no sales view.');
}

function checkPrices(draft: SimState, prices: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, price] of Object.entries(prices)) {
    const m = draft.master.materials.find((x) => x.id === id) ?? refuse(`Material ${id} does not exist.`);
    if (m.type !== 'raw') refuse(`${m.name} is a finished good. Suppliers sell components.`);
    if (!(price > 0)) refuse(`Enter a price above zero for ${m.id}.`);
    out[id] = round2(price);
  }
  return out;
}

class Refused extends Error {}

function refuse(message: string): never {
  throw new Refused(message);
}

export function applyAction(state: SimState, action: Action): StepResult {
  const draft = upgradeState(clone(state));
  const events: SimEvent[] = [];
  const say = (kind: SimEvent['kind'], text: string, ref?: string) =>
    events.push({ week: draft.week, kind, text, ref });

  try {
    switch (action.type) {
      case 'createRequisition': {
        const lines = action.lines.filter((l) => l.qty > 0);
        if (!lines.length) refuse('Add at least one material with a quantity above zero.');
        const id = nextId(draft, 'pr');
        draft.docs.prs.push({
          id,
          week: draft.week,
          note: action.note,
          status: 'open',
          lines: lines.map((l) => ({
            materialId: l.materialId,
            qty: Math.floor(l.qty),
            unitPrice: getMaterial(draft, l.materialId).standardCost,
          })),
        });
        say('info', `Requisition ${id} created and waiting for approval.`, id);
        break;
      }

      case 'approveRequisition':
      case 'rejectRequisition': {
        const pr = draft.docs.prs.find((p) => p.id === action.prId) ?? refuse('Requisition not found.');
        if (pr.status !== 'open') refuse(`${pr.id} is already ${pr.status}.`);
        pr.status = action.type === 'approveRequisition' ? 'approved' : 'rejected';
        say('info', `Requisition ${pr.id} ${pr.status}.`, pr.id);
        break;
      }

      case 'createPurchaseOrder': {
        const vendor = getVendor(draft, action.vendorId);
        const lines = action.lines.filter((l) => l.qty > 0);
        if (!lines.length) refuse('A purchase order needs at least one line.');
        for (const l of lines) {
          const m = getMaterial(draft, l.materialId);
          needView(m, 'purchasing', 'it cannot be ordered');
          needView(m, 'accounting', 'the system cannot value it in stock');
          if (vendor.prices[l.materialId] === undefined) {
            refuse(`${vendor.name} does not sell ${m.name.toLowerCase()}s. There is no purchasing price for it in the supplier's record.`);
          }
        }
        if (action.prId) {
          const pr = draft.docs.prs.find((p) => p.id === action.prId) ?? refuse('Requisition not found.');
          if (pr.status !== 'approved') refuse(`${pr.id} must be approved before it becomes a PO.`);
          pr.status = 'converted';
        } else {
          draft.audit.posWithoutRequisition += 1;
        }
        const id = nextId(draft, 'po');
        const due = draft.week + vendor.leadTimeWeeks;
        draft.docs.pos.push({
          id,
          prId: action.prId,
          vendorId: vendor.id,
          week: draft.week,
          dueWeek: due,
          expectedWeek: due,
          lines: lines.map((l) => ({
            materialId: l.materialId,
            qty: Math.floor(l.qty),
            unitPrice: vendor.prices[l.materialId],
          })),
          status: 'open',
        });
        chargeOrderCost(draft, id);
        say(
          action.prId ? 'info' : 'warning',
          action.prId
            ? `${id} sent to ${vendor.name}. Promised for week ${due}.`
            : `${id} sent to ${vendor.name} without an approved requisition (maverick buying). Promised for week ${due}.`,
          id,
        );
        break;
      }

      case 'expeditePurchaseOrder': {
        const po = draft.docs.pos.find((p) => p.id === action.poId) ?? refuse('PO not found.');
        if (po.status !== 'open') refuse(`${po.id} has already shipped or is closed.`);
        if (po.expectedWeek <= draft.week + 1) refuse(`${po.id} already arrives next week.`);
        const fee = round2(lineTotal(po.lines) * draft.config.expediteFeeRate);
        po.expectedWeek = draft.week + 1;
        po.lockedArrival = true;
        po.expedited = true;
        draft.finance.cash -= fee;
        draft.finance.ledger.push({ week: draft.week, category: 'expedite', amount: -fee, memo: `Expedite ${po.id}`, ref: po.id });
        say('warning', `Paid $${fee.toFixed(0)} to expedite ${po.id}. It now arrives in week ${po.expectedWeek}.`, po.id);
        break;
      }

      case 'cancelPurchaseOrder': {
        const po = draft.docs.pos.find((p) => p.id === action.poId) ?? refuse('PO not found.');
        if (po.status !== 'open') refuse(`${po.id} has already shipped and cannot be cancelled.`);
        po.status = 'cancelled';
        say('info', `${po.id} cancelled.`, po.id);
        break;
      }

      case 'postGoodsReceipt': {
        const shp = draft.docs.shipments.find((s) => s.id === action.shipmentId) ?? refuse('Shipment not found.');
        if (shp.received) refuse(`${shp.id} has already been received.`);
        for (const l of shp.lines) needView(getMaterial(draft, l.materialId), 'accounting', 'the goods receipt cannot be valued');
        postReceipt(draft, shp.id, events, action.stockType);
        break;
      }

      case 'postInvoice': {
        const inv = draft.docs.invoices.find((i) => i.id === action.invoiceId) ?? refuse('Invoice not found.');
        if (inv.posted !== false) refuse(`${inv.id} is already posted.`);
        const diff = round2(action.amount - inv.total);
        if (diff !== 0) {
          refuse(
            `The amount entered is $${Math.abs(diff).toFixed(2)} ${diff > 0 ? 'more' : 'less'} than the supplier's invoice. Enter what the supplier billed.`,
          );
        }
        inv.posted = true;
        const match = matchInvoice(draft, inv);
        inv.matchStatus = match.status;
        inv.matchNotes = match.notes;
        if (match.status === 'matched') say('good', `${inv.id} posted. PO, receipt and invoice agree, so it is ready to pay.`, inv.id);
        else if (match.status === 'awaiting_receipt') say('warning', `${inv.id} posted, but nothing has been received yet. It cannot be paid until the goods receipt is posted.`, inv.id);
        else say('bad', `${inv.id} posted and blocked for payment: ${match.notes[0]}`, inv.id);
        break;
      }

      case 'payInvoice': {
        const inv = draft.docs.invoices.find((i) => i.id === action.invoiceId) ?? refuse('Invoice not found.');
        if (inv.paid) refuse(`${inv.id} is already paid.`);
        if (inv.posted === false) refuse(`${inv.id} has not been posted yet. Post it in accounts payable first.`);
        if (inv.matchStatus === 'disputed') refuse(`${inv.id} is disputed. Wait for the corrected invoice.`);
        const match = matchInvoice(draft, inv);
        let cashOut = inv.total;
        if (inv.discountWeek !== undefined && inv.discountRate && draft.week <= inv.discountWeek && match.status === 'matched') {
          const discount = round2(inv.total * inv.discountRate);
          cashOut -= discount;
          draft.audit.discountsTaken += 1;
          draft.finance.ledger.push({ week: draft.week, category: 'discount', amount: discount, memo: `Early-payment discount ${inv.id}`, ref: inv.id });
          say('good', `Took a $${discount.toFixed(0)} early-payment discount on ${inv.id}.`, inv.id);
        }
        if (match.status === 'matched') {
          draft.finance.ledger.push({ week: draft.week, category: 'purchase', amount: -inv.total, memo: `Paid ${inv.id}`, ref: inv.id });
          say('good', `Paid ${inv.id}: $${cashOut.toFixed(0)}. 3-way match passed.`, inv.id);
        } else {
          const over = round2(inv.total - match.payableAmount);
          draft.audit.invoicesPaidUnmatched += 1;
          draft.finance.ledger.push({ week: draft.week, category: 'purchase', amount: -match.payableAmount, memo: `Paid ${inv.id}`, ref: inv.id });
          if (over > 0) {
            draft.finance.ledger.push({ week: draft.week, category: 'overpayment', amount: -over, memo: `Overpaid ${inv.id}`, ref: inv.id });
          }
          say('bad', `Paid ${inv.id} without a clean 3-way match. $${over.toFixed(0)} paid for goods or prices we never agreed to.`, inv.id);
        }
        draft.finance.cash -= cashOut;
        inv.paid = true;
        inv.paidWeek = draft.week;
        closePoIfDone(draft, inv.poId);
        break;
      }

      case 'disputeInvoice': {
        const inv = draft.docs.invoices.find((i) => i.id === action.invoiceId) ?? refuse('Invoice not found.');
        if (inv.paid) refuse(`${inv.id} is already paid.`);
        if (inv.posted === false) refuse(`${inv.id} has not been posted yet. Post it first so the system can check it.`);
        const match = matchInvoice(draft, inv);
        if (match.status === 'matched') refuse(`${inv.id} matches. There is nothing to dispute.`);
        if (match.status === 'awaiting_receipt') refuse(`Post the goods receipt for ${inv.poId} first, so you know what arrived.`);
        if (match.status === 'disputed') refuse(`${inv.id} is already disputed.`);
        inv.matchStatus = 'disputed';
        inv.disputedWeek = draft.week;
        inv.matchNotes = ['Disputed with the vendor; a corrected invoice is on its way.'];
        say('info', `Disputed ${inv.id} with the vendor. Expect a corrected invoice next week.`, inv.id);
        break;
      }


      // ---------- Inventory: stock types ----------
      case 'transferStock': {
        getMaterial(draft, action.materialId);
        const qty = Math.floor(action.qty);
        if (qty <= 0) refuse('Enter a quantity above zero.');
        if (action.from === action.to) refuse('Choose two different stock types.');
        const have = stockOf(draft, action.materialId, action.from);
        if (have < qty) refuse(`Only ${have} in ${STOCK_NAME[action.from]} stock. You cannot move ${qty}.`);
        addStock(draft, action.materialId, action.from, -qty);
        addStock(draft, action.materialId, action.to, qty);
        const id = nextId(draft, 'mvt');
        const mt = movementType(action.from, action.to);
        draft.docs.movements.push({ id, week: draft.week, materialId: action.materialId, qty, movementType: mt, from: action.from, to: action.to });
        say('info', `${id} (movement ${mt}): moved ${qty} ${getMaterial(draft, action.materialId).name.toLowerCase()}s from ${STOCK_NAME[action.from]} to ${STOCK_NAME[action.to]} stock.`, id);
        break;
      }

      case 'scrapStock': {
        const material = getMaterial(draft, action.materialId);
        const qty = Math.floor(action.qty);
        if (qty <= 0) refuse('Enter a quantity above zero.');
        const have = stockOf(draft, action.materialId, action.from);
        if (have < qty) refuse(`Only ${have} in ${STOCK_NAME[action.from]} stock. You cannot scrap ${qty}.`);
        addStock(draft, action.materialId, action.from, -qty);
        const id = nextId(draft, 'mvt');
        const mt = movementType(action.from);
        draft.docs.movements.push({ id, week: draft.week, materialId: action.materialId, qty, movementType: mt, from: action.from });
        const value = round2(qty * material.standardCost);
        // A write-off: no cash moves, but the stock's value becomes a cost.
        draft.finance.ledger.push({ week: draft.week, category: 'scrap', amount: -value, memo: `Scrapped ${qty} ${material.name.toLowerCase()}s`, ref: id });
        say('warning', `${id} (movement ${mt}): scrapped ${qty} ${material.name.toLowerCase()}s. $${value.toFixed(0)} of stock written off.`, id);
        break;
      }

      // ---------- Order-to-cash ----------
      case 'setOrderPolicy': {
        if (action.partialShipments !== undefined) draft.config.partialShipments = action.partialShipments;
        if (action.priorityCustomerId !== undefined) {
          if (action.priorityCustomerId && !draft.master.customers.some((c) => c.id === action.priorityCustomerId)) refuse('Customer not found.');
          draft.config.priorityCustomerId = action.priorityCustomerId ?? undefined;
        }
        const parts = [
          draft.config.partialShipments ? 'ship what is available when an order cannot ship in full' : 'ship complete orders only',
          draft.config.priorityCustomerId ? `${customerName(draft, draft.config.priorityCustomerId)} first` : 'oldest orders first',
        ];
        say('info', `Order policy: ${parts.join(', ')}.`);
        break;
      }

      case 'createSalesOrder': {
        const customer = draft.master.customers.find((c) => c.id === action.customerId) ?? refuse('Customer not found.');
        const lines = action.lines.filter((l) => l.qty > 0);
        if (!lines.length) refuse('A sales order needs at least one line with a quantity above zero.');
        for (const l of lines) {
          const m = getMaterial(draft, l.materialId);
          if (m.type !== 'finished') refuse(`${m.name} is a component. Customers can only order finished goods.`);
          needView(m, 'sales', 'it cannot be sold');
        }
        const requestedWeek = action.requestedWeek ?? draft.week + draft.config.customerLeadWeeks;
        if (requestedWeek < draft.week) refuse('The requested delivery week is in the past.');
        const id = nextId(draft, 'so');
        const soLines = lines.map((l) => ({ materialId: l.materialId, qty: Math.floor(l.qty), unitPrice: getMaterial(draft, l.materialId).salesPrice ?? 0 }));
        const confirmed = Math.min(...soLines.map((l) => Math.max(0, Math.min(l.qty, available(draft, l.materialId)))));
        draft.docs.salesOrders.push({ id, customerId: customer.id, week: draft.week, requestedWeek, lines: soLines, status: 'open', confirmedQty: confirmed });
        const total = soLines.reduce((s, l) => s + l.qty, 0);
        say(
          confirmed >= total ? 'good' : 'warning',
          confirmed >= total
            ? `Sales order ${id} saved for ${customer.name}: ${total} units confirmed for week ${requestedWeek}.`
            : `Sales order ${id} saved for ${customer.name}, but only ${confirmed} of ${total} units are available. The rest needs new stock before week ${requestedWeek}.`,
          id,
        );
        break;
      }

      case 'createDelivery': {
        const so = draft.docs.salesOrders.find((o) => o.id === action.salesOrderId) ?? refuse('Sales order not found.');
        if (so.status !== 'open') refuse(`${so.id} is ${so.status === 'shipped' ? 'already fully shipped' : 'cancelled'}.`);
        if (so.lines.length !== 1) refuse('Deliveries handle one item per order in this system.');
        const line = so.lines[0];
        const remaining = undeliveredQty(draft, so);
        if (!remaining) refuse(`Every unit of ${so.id} is already on a delivery.`);
        const qty = Math.floor(action.qty ?? remaining);
        if (qty <= 0) refuse('Enter a delivery quantity above zero.');
        if (qty > remaining) refuse(`Only ${remaining} units of ${so.id} still need a delivery.`);
        const free = available(draft, line.materialId);
        if (free < qty) refuse(`Only ${free} ${getMaterial(draft, line.materialId).name.toLowerCase()}s are available to pick. Deliver fewer, or wait for stock.`);
        draft.inventory[line.materialId].reserved += qty;
        const id = nextId(draft, 'dlv');
        draft.docs.deliveries.push({ id, soId: so.id, customerId: so.customerId, week: draft.week, lines: [{ materialId: line.materialId, qty }], goodsIssued: false });
        say(
          qty < remaining ? 'warning' : 'info',
          qty < remaining
            ? `Delivery ${id} created for ${qty} of the ${orderQty(so)} units on ${so.id} (a partial delivery). Stock is picked and waiting for goods issue.`
            : `Delivery ${id} created for ${so.id}. ${qty} units are picked and waiting for goods issue.`,
          id,
        );
        break;
      }

      case 'postGoodsIssue': {
        const dlv = draft.docs.deliveries.find((d) => d.id === action.deliveryId) ?? refuse('Delivery not found.');
        if (dlv.goodsIssued) refuse(`Goods issue for ${dlv.id} is already posted.`);
        const so = draft.docs.salesOrders.find((o) => o.id === dlv.soId) ?? refuse('Sales order not found.');
        let qty = 0;
        for (const l of dlv.lines) {
          const rec = draft.inventory[l.materialId];
          rec.onHand -= l.qty;
          rec.reserved = Math.max(0, rec.reserved - l.qty);
          qty += l.qty;
        }
        dlv.goodsIssued = true;
        dlv.giWeek = draft.week;
        recordShipment(so, draft.week, qty);
        const late = draft.week > so.requestedWeek;
        say(
          late ? 'warning' : 'good',
          `Goods issue posted for ${dlv.id}: ${qty} units left the warehouse for ${customerName(draft, so.customerId)}${late ? `, ${draft.week - so.requestedWeek} week(s) after the requested week` : ''}.`,
          dlv.id,
        );
        break;
      }

      case 'createBilling': {
        const dlv = draft.docs.deliveries.find((d) => d.id === action.deliveryId) ?? refuse('Delivery not found.');
        if (!dlv.goodsIssued) refuse(`Post goods issue for ${dlv.id} first. You bill what has shipped.`);
        if (draft.docs.bills.some((b) => b.kind === 'invoice' && b.deliveryId === dlv.id)) refuse(`${dlv.id} is already billed.`);
        const so = draft.docs.salesOrders.find((o) => o.id === dlv.soId) ?? refuse('Sales order not found.');
        const lines = dlv.lines.map((l) => ({ materialId: l.materialId, qty: l.qty, unitPrice: so.lines.find((x) => x.materialId === l.materialId)?.unitPrice ?? 0 }));
        const id = nextId(draft, 'bil');
        const total = lineTotal(lines);
        draft.docs.bills.push({
          id,
          kind: 'invoice',
          soId: so.id,
          deliveryId: dlv.id,
          customerId: so.customerId,
          week: draft.week,
          dueWeek: draft.week + draft.config.customerPaymentWeeks,
          lines,
          total,
          cleared: false,
        });
        say('good', `Billing document ${id} created: $${total.toFixed(0)} owed by ${customerName(draft, so.customerId)}, due week ${draft.week + draft.config.customerPaymentWeeks}.`, id);
        break;
      }

      case 'approveClaim': {
        const claim = draft.docs.claims.find((c) => c.id === action.claimId) ?? refuse('Claim not found.');
        if (claim.status !== 'open') refuse(`${claim.id} is already ${claim.status}.`);
        const qty = Math.floor(action.qty);
        if (qty <= 0) refuse('Enter how many units to credit.');
        if (qty > claim.claimedQty) refuse(`The customer claimed ${claim.claimedQty} units. You cannot credit more than that.`);
        if (claim.reason === 'over') refuse('An over-delivery is not credited: the customer either returns the extra units or is billed for them.');
        const proof = provableQty(draft, claim);
        if (qty > proof) draft.audit.creditsWithoutProof += qty - proof;
        claim.status = 'approved';
        claim.approvedQty = qty;
        say(
          qty > proof ? 'warning' : 'info',
          qty > proof
            ? `Credit memo request created for ${qty} units on ${claim.id}, but the proof of delivery only supports ${proof}.`
            : `Credit memo request created for ${qty} units on ${claim.id}. Bill it to issue the credit memo.`,
          claim.id,
        );
        break;
      }

      case 'rejectClaim': {
        const claim = draft.docs.claims.find((c) => c.id === action.claimId) ?? refuse('Claim not found.');
        if (claim.status !== 'open') refuse(`${claim.id} is already ${claim.status}.`);
        claim.status = 'rejected';
        const proof = provableQty(draft, claim);
        if (proof > 0 && claim.reason !== 'over') draft.audit.validClaimsRejected += 1;
        say(proof > 0 && claim.reason !== 'over' ? 'bad' : 'info', proof > 0 && claim.reason !== 'over'
          ? `${claim.id} rejected, although the proof of delivery shows ${proof} unit(s) ${claim.reason}. ${customerName(draft, claim.customerId)} will not be happy.`
          : `${claim.id} rejected. The proof of delivery does not support it.`, claim.id);
        break;
      }

      case 'createCreditMemo': {
        const claim = draft.docs.claims.find((c) => c.id === action.claimId) ?? refuse('Claim not found.');
        if (claim.status === 'credited') refuse(`${claim.id} already has a credit memo.`);
        if (claim.status !== 'approved') refuse(`${claim.id} is ${claim.status}. Approve the claim (create the credit memo request) first.`);
        const so = draft.docs.salesOrders.find((o) => o.id === claim.soId) ?? refuse('Sales order not found.');
        const unitPrice = so.lines.find((l) => l.materialId === claim.materialId)?.unitPrice ?? 0;
        const lines = [{ materialId: claim.materialId, qty: claim.approvedQty ?? 0, unitPrice }];
        const total = lineTotal(lines);
        const id = nextId(draft, 'bil');
        const invoice = draft.docs.bills.find((b) => b.kind === 'invoice' && b.soId === so.id);
        // If the customer has already paid, the credit is refunded now; otherwise it is netted from their payment.
        const refundNow = !invoice || invoice.cleared;
        draft.docs.bills.push({
          id,
          kind: 'credit_memo',
          soId: so.id,
          deliveryId: claim.deliveryId,
          claimId: claim.id,
          customerId: claim.customerId,
          week: draft.week,
          dueWeek: draft.week,
          lines,
          total,
          cleared: refundNow,
          clearedWeek: refundNow ? draft.week : undefined,
        });
        claim.status = 'credited';
        claim.creditMemoId = id;
        if (refundNow) {
          draft.finance.cash -= total;
          draft.finance.ledger.push({ week: draft.week, category: 'refund', amount: -total, memo: `Credit memo ${id} refunded`, ref: id });
        }
        say(
          'info',
          refundNow
            ? `Credit memo ${id} issued for $${total.toFixed(0)}. ${customerName(draft, claim.customerId)} had already paid, so the money was refunded.`
            : `Credit memo ${id} issued for $${total.toFixed(0)}. It comes off what ${customerName(draft, claim.customerId)} pays on ${invoice!.id}.`,
          id,
        );
        break;
      }

      // ---------- Planning ----------
      case 'runMrp': {
        if (action.materialId) getMaterial(draft, action.materialId);
        runMrp(draft, action.materialId ?? 'all', events);
        break;
      }

      case 'convertPlannedOrder': {
        const plo = draft.docs.plannedOrders.find((p) => p.id === action.plannedOrderId) ?? refuse('Planned order not found. MRP may have replaced it: run MRP again and use the new number.');
        if (plo.status !== 'open') refuse(`${plo.id} is already converted.`);
        if (plo.kind === 'production') {
          if (!draft.config.productionOrders) {
            refuse(`${plo.id} is for in-house production. In this scenario the shop assembles from parts in stock, so there are no production orders to convert it into.`);
          }
          const po = createProductionOrder(draft, plo.materialId, plo.qty, Math.max(draft.week, plo.startWeek), Math.max(draft.week, plo.week));
          po.plannedOrderId = plo.id;
          plo.status = 'converted';
          say('info', `Planned order ${plo.id} converted to production order ${po.id} for ${po.qty} ${getMaterial(draft, po.materialId).name.toLowerCase()}s, due week ${po.dueWeek}. Release it when the shop should start.`, po.id);
          break;
        }
        const m = getMaterial(draft, plo.materialId);
        needView(m, 'purchasing', 'it cannot be ordered');
        const id = nextId(draft, 'pr');
        draft.docs.prs.push({
          id,
          week: draft.week,
          needWeek: plo.week,
          plannedOrderId: plo.id,
          note: `From planned order ${plo.id}: needed in week ${plo.week}`,
          status: 'open',
          lines: [{ materialId: m.id, qty: plo.qty, unitPrice: m.standardCost }],
        });
        plo.status = 'converted';
        plo.prId = id;
        say('info', `Planned order ${plo.id} converted to requisition ${id} for ${plo.qty} ${m.name.toLowerCase()}s, needed in week ${plo.week}.`, id);
        break;
      }

      case 'setPlanningParams': {
        const m = getMaterial(draft, action.materialId);
        applyPlanning(draft, m, action);
        const p = [
          m.mrpType && `MRP type ${m.mrpType}`,
          m.safetyStock !== undefined && `safety stock ${m.safetyStock}`,
          m.reorderPoint !== undefined && `reorder point ${m.reorderPoint}`,
          m.lotSizing === 'FX' ? `fixed lot ${m.fixedLotSize}` : m.lotSizing === 'EX' ? 'lot for lot' : undefined,
        ].filter(Boolean);
        say('info', `Planning for ${m.name.toLowerCase()}s saved${p.length ? `: ${p.join(', ')}` : ''}.`);
        break;
      }

      // ---------- Production ----------
      case 'createProductionOrder': {
        if (!draft.config.productionOrders) refuse('In this scenario the shop assembles automatically. Production orders start in Module 5.');
        const qty = Math.floor(action.qty);
        if (!(qty > 0)) refuse('Enter a quantity above zero.');
        const start = action.startWeek ?? draft.week;
        const due = action.dueWeek ?? start;
        if (start < draft.week) refuse(`The start week cannot be in the past. This is week ${draft.week}.`);
        if (due < start) refuse('The finish week cannot be before the start week.');
        const po = createProductionOrder(draft, action.materialId, qty, start, due);
        const name = getMaterial(draft, po.materialId).name.toLowerCase();
        say('info', `Production order ${po.id} created for ${qty} ${name}s, start week ${start}, finish week ${due}.`, po.id);
        if (action.release) releaseProductionOrder(draft, po.id, say);
        break;
      }

      case 'releaseProductionOrder':
        releaseProductionOrder(draft, action.orderId, say);
        break;

      case 'cancelProductionOrder': {
        const po = draft.docs.productionOrders.find((p) => p.id === action.orderId) ?? refuse(`Production order ${action.orderId} not found.`);
        if (po.status === 'completed' || po.status === 'cancelled') refuse(`${po.id} is already ${po.status}.`);
        const started = po.qtyGood + po.qtyScrap;
        if (started > 0) {
          const dropped = po.qty - started;
          po.qty = started;
          po.status = 'completed';
          po.completedWeek = draft.week;
          say('info', `${po.id} technically completed at ${started} units. The other ${dropped} will not be built.`, po.id);
        } else {
          po.status = 'cancelled';
          say('info', `Production order ${po.id} cancelled.`, po.id);
        }
        break;
      }

      case 'setOvertime': {
        const max = draft.config.overtimeCapacity ?? 0;
        if (max <= 0) refuse('This shop has no overtime available.');
        const units = Math.floor(action.units);
        if (!(units >= 0)) refuse('Overtime cannot be negative.');
        if (units > max) refuse(`The crew can add at most ${max} units a week on overtime.`);
        draft.config.overtimeUnits = units;
        const cost = draft.config.overtimeCostPerUnit ?? 0;
        say(
          'info',
          units
            ? `Overtime planned: up to ${units} extra units a week, ${cost ? `$${cost} for each unit built on it` : 'paid when used'}. Capacity is now ${draft.config.assemblyCapacity + units} a week.`
            : `Overtime cancelled. Capacity is back to ${draft.config.assemblyCapacity} a week.`,
        );
        break;
      }

      // ---------- Master data ----------
      case 'createMaterial': {
        const id = action.id.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9-]{1,17}$/.test(id)) refuse('A material number uses 2 to 18 letters, digits and dashes.');
        if (draft.master.materials.some((m) => m.id === id)) refuse(`Material ${id} already exists. Change it with MAT-CHANGE (SAP: MM02).`);
        const name = action.name.trim();
        if (!name) refuse('Enter a description for the material.');
        if (action.materialType !== 'raw' && action.materialType !== 'finished') refuse('Choose a material type.');
        const views = Object.fromEntries(MATERIAL_VIEWS.map((v) => [v, !!action.views[v]])) as Record<MaterialView, boolean>;
        if (action.materialType === 'raw') views.sales = false;
        const m: Material = {
          id,
          name,
          type: action.materialType,
          uom: 'ea',
          standardCost: round2(action.standardCost ?? 0),
          ...(action.salesPrice !== undefined ? { salesPrice: round2(action.salesPrice) } : {}),
          views,
          createdWeek: draft.week,
        };
        if (views.mrp) applyPlanning(draft, m, action);
        checkViews(m);
        draft.master.materials.push(m);
        draft.inventory[id] = { onHand: 0, reserved: 0, quality: 0, blocked: 0 };
        const missing = MATERIAL_VIEWS.filter((v) => !views[v] && !(v === 'sales' && m.type === 'raw')).map((v) => VIEW_NAME[v]);
        say(
          missing.length ? 'warning' : 'good',
          `Material ${id} created${missing.length ? `, without the ${missing.join(', ')} view${missing.length === 1 ? '' : 's'}` : ''}.`,
        );
        break;
      }

      case 'changeMaterial': {
        const m = getMaterial(draft, action.materialId);
        if (action.name !== undefined) {
          if (!action.name.trim()) refuse('The description cannot be empty.');
          m.name = action.name.trim();
        }
        if (action.views) {
          m.views = { ...(m.views ?? {}) };
          for (const v of MATERIAL_VIEWS) {
            if (action.views[v] === undefined) continue;
            if (action.views[v] === false && hasView(m, v)) refuse(`A view cannot be removed once it is maintained. Ask master data to flag the material for deletion instead.`);
            m.views[v] = action.views[v];
          }
        }
        if (action.standardCost !== undefined) m.standardCost = round2(action.standardCost);
        if (action.salesPrice !== undefined) m.salesPrice = round2(action.salesPrice);
        applyPlanning(draft, m, action);
        checkViews(m);
        say('good', `Material ${m.id} changed.`);
        break;
      }

      case 'createVendor': {
        const name = action.name.trim();
        if (!name) refuse('Enter the supplier name.');
        if (draft.master.vendors.some((v) => v.name.toLowerCase() === name.toLowerCase())) refuse(`${name} already exists as a supplier. Duplicate supplier records lead to duplicate payments.`);
        const lead = Math.floor(action.leadTimeWeeks);
        if (!(lead >= 1 && lead <= 12)) refuse('Planned delivery time must be 1 to 12 weeks.');
        if (!TERMS.includes(action.paymentTerms)) refuse('Choose payment terms: NET15, NET30 or 2/10NET30.');
        const prices = checkPrices(draft, action.prices);
        const id = nextId(draft, 'bp');
        draft.master.vendors.push({
          id,
          name,
          leadTimeWeeks: lead,
          onTimeRate: 0.95,
          qualityRate: 1,
          invoiceErrorRate: 0,
          paymentTerms: action.paymentTerms,
          prices,
          createdWeek: draft.week,
        });
        const n = Object.keys(prices).length;
        say(n ? 'good' : 'warning', n ? `Supplier ${id} created for ${name}.` : `Supplier ${id} created for ${name}, but with no material prices it cannot be ordered from.`, id);
        break;
      }

      case 'changeVendor': {
        const v = getVendor(draft, action.vendorId);
        if (action.leadTimeWeeks !== undefined) {
          const lead = Math.floor(action.leadTimeWeeks);
          if (!(lead >= 1 && lead <= 12)) refuse('Planned delivery time must be 1 to 12 weeks.');
          v.leadTimeWeeks = lead;
        }
        if (action.paymentTerms !== undefined) {
          if (!TERMS.includes(action.paymentTerms)) refuse('Choose payment terms: NET15, NET30 or 2/10NET30.');
          v.paymentTerms = action.paymentTerms;
        }
        if (action.prices) v.prices = { ...v.prices, ...checkPrices(draft, action.prices) };
        say('good', `Supplier ${v.id} (${v.name}) changed.`, v.id);
        break;
      }

      default: {
        const never: never = action;
        refuse(`Unknown action ${(never as { type: string }).type}`);
      }
    }
  } catch (err) {
    if (err instanceof Refused) return { state, events: [], error: err.message };
    throw err;
  }

  draft.events.push(...events);
  // Saves from before the log existed have none; their runs simply cannot be replayed.
  if (draft.actionLog) draft.actionLog.push({ week: draft.week, action });
  return { state: draft, events };
}

function createProductionOrder(draft: SimState, materialId: string, qty: number, startWeek: number, dueWeek: number): ProductionOrder {
  const m = getMaterial(draft, materialId);
  if (!draft.master.boms.some((b) => b.parentId === m.id)) refuse(`${m.name} has no bill of materials, so it cannot be produced. It is bought.`);
  const po: ProductionOrder = {
    id: nextId(draft, 'prd'),
    materialId: m.id,
    qty,
    week: draft.week,
    startWeek,
    dueWeek,
    status: 'created',
    qtyGood: 0,
    qtyScrap: 0,
    confirmations: [],
  };
  draft.docs.productionOrders.push(po);
  return po;
}

/** Release a production order after checking its components. Missing parts warn but do not block. */
function releaseProductionOrder(draft: SimState, orderId: string, say: (kind: SimEvent['kind'], text: string, ref?: string) => void): void {
  const po = draft.docs.productionOrders.find((p) => p.id === orderId) ?? refuse(`Production order ${orderId} not found.`);
  if (po.status !== 'created') refuse(`${po.id} is ${po.status === 'released' ? 'already released' : po.status}.`);
  po.status = 'released';
  po.releasedWeek = draft.week;
  const missing = missingComponents(draft, po);
  if (missing.length) {
    say(
      'warning',
      `${po.id} released, but the availability check found missing parts: ${missing.map((x) => `${x.short} ${getMaterial(draft, x.componentId).name.toLowerCase()}s`).join(', ')}. The shop builds what the parts allow.`,
      po.id,
    );
  } else {
    say('good', `${po.id} released to the shop floor. All components are in stock.`, po.id);
  }
}

/**
 * Availability check for a production order: components still to be used by released orders that
 * come before it, plus this one, against unrestricted stock.
 */
export function missingComponents(state: SimState, po: ProductionOrder): { componentId: string; short: number }[] {
  const bom = state.master.boms.find((b) => b.parentId === po.materialId);
  if (!bom) return [];
  const ahead = state.docs.productionOrders.filter(
    (p) => p.id !== po.id && p.status === 'released' && (p.dueWeek < po.dueWeek || (p.dueWeek === po.dueWeek && p.id < po.id)),
  );
  return bom.lines
    .map((l) => {
      const needed = [...ahead, po].reduce((s, p) => s + toStart(p) * (state.master.boms.find((b) => b.parentId === p.materialId)?.lines.find((x) => x.componentId === l.componentId)?.qty ?? 0), 0);
      const have = state.inventory[l.componentId]?.onHand ?? 0;
      return { componentId: l.componentId, short: Math.max(0, needed - have) };
    })
    .filter((x) => x.short > 0);
}

/** Post a goods receipt for a shipment on the dock. Mutates the draft. */
export function postReceipt(draft: SimState, shipmentId: string, events: SimEvent[], stockType: StockType = 'unrestricted'): void {
  const shp = draft.docs.shipments.find((s) => s.id === shipmentId);
  if (!shp || shp.received) return;
  const id = nextId(draft, 'gr');
  draft.docs.receipts.push({
    id,
    poId: shp.poId,
    shipmentId: shp.id,
    week: draft.week,
    lines: shp.lines.map((l) => ({
      materialId: l.materialId,
      qtyReceived: l.qtyShipped - l.qtyDamaged,
      qtyDamaged: l.qtyDamaged,
    })),
    ...(stockType !== 'unrestricted' ? { stockType } : {}),
  });
  for (const l of shp.lines) {
    addStock(draft, l.materialId, stockType, l.qtyShipped - l.qtyDamaged);
  }
  shp.received = true;
  const po = draft.docs.pos.find((p) => p.id === shp.poId);
  if (po) po.status = 'received';
  const damaged = shp.lines.reduce((s, l) => s + l.qtyDamaged, 0);
  events.push({
    week: draft.week,
    kind: damaged ? 'warning' : 'good',
    text: damaged
      ? `${id} posted for ${shp.poId}: ${damaged} damaged unit(s) set aside (OS&D). Only good units went into ${STOCK_NAME[stockType]} stock.`
      : stockType === 'unrestricted'
        ? `${id} posted for ${shp.poId}. Everything arrived in good condition.`
        : `${id} posted for ${shp.poId} into ${STOCK_NAME[stockType]} stock. It cannot be used until it is released.`,
    ref: id,
  });
  refreshMatches(draft);
  if (po) closePoIfDone(draft, po.id);
}

function closePoIfDone(draft: SimState, poId: string): void {
  const po = draft.docs.pos.find((p) => p.id === poId);
  if (!po || po.status !== 'received') return;
  const invoices = draft.docs.invoices.filter((i) => i.poId === poId);
  if (invoices.length && invoices.every((i) => i.paid)) po.status = 'closed';
}
