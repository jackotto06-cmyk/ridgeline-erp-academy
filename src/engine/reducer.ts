// applyAction(state, action) -> { state, events }
// Pure: the input state is never changed. A refused action returns the original
// state with an `error`.

import type { Action } from './actions';
import type { SimEvent, SimState, StepResult } from './types';
import { clone, getMaterial, getVendor, lineTotal, nextId, round2 } from './state';
import { matchInvoice, refreshMatches } from './processes/procureToPay';

class Refused extends Error {}

function refuse(message: string): never {
  throw new Refused(message);
}

export function applyAction(state: SimState, action: Action): StepResult {
  const draft = clone(state);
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
          if (vendor.prices[l.materialId] === undefined) {
            refuse(`${vendor.name} does not sell ${getMaterial(draft, l.materialId).name.toLowerCase()}s.`);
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
        postReceipt(draft, shp.id, events);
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

/** Post a goods receipt for a shipment on the dock. Mutates the draft. */
export function postReceipt(draft: SimState, shipmentId: string, events: SimEvent[]): void {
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
  });
  for (const l of shp.lines) {
    draft.inventory[l.materialId].onHand += l.qtyShipped - l.qtyDamaged;
  }
  shp.received = true;
  const po = draft.docs.pos.find((p) => p.id === shp.poId);
  if (po) po.status = 'received';
  const damaged = shp.lines.reduce((s, l) => s + l.qtyDamaged, 0);
  events.push({
    week: draft.week,
    kind: damaged ? 'warning' : 'good',
    text: damaged
      ? `${id} posted for ${shp.poId}: ${damaged} damaged unit(s) set aside (OS&D). Only good units went into stock.`
      : `${id} posted for ${shp.poId}. Everything arrived in good condition.`,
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
