// advanceWeek(state) -> { state, events }
// Closes the current week (build, ship, charge costs, record KPIs), then opens
// the next one (deliveries arrive, vendors invoice, customers order).

import type { SimEvent, SimState, StepResult } from './types';
import { Rng } from './rng';
import { clone, getMaterial, getVendor, inventoryValue, lineTotal, nextId, round2, upgradeState } from './state';
import { assemble, runProduction } from './processes/production';
import { billedThisWeek, cancelStaleOrders, customerWeek, manualCogs, shipDueOrders } from './processes/orderToCash';
import { matchInvoice, receivedGoodQty, refreshMatches, termsInWeeks } from './processes/procureToPay';
import { postReceipt } from './reducer';
import { autoReorder } from './processes/planning';
import { weeklyKpis } from './kpis';

export function advanceWeek(state: SimState): StepResult {
  const s = upgradeState(clone(state));
  const events: SimEvent[] = [];
  const supply = new Rng(s.rng.supply);
  const demand = new Rng(s.rng.demand);
  const W = s.week;

  // ----- Close week W -----
  const { shortParts, production } = s.config.productionOrders
    ? runProduction(s, events)
    : { ...assemble(s, events), production: undefined };
  const tally = s.config.manualOrderToCash
    ? { revenue: billedThisWeek(s, 'invoice'), cogs: manualCogs(s) }
    : shipDueOrders(s, events);
  // Credit memos give back revenue in both modes.
  tally.revenue = round2(tally.revenue - billedThisWeek(s, 'credit_memo'));
  const lostOrders = cancelStaleOrders(s, events);
  if (s.config.autoPayInvoices) autoPay(s, events);
  chargeLateFees(s, events);
  chargeWeeklyCosts(s);
  const kpis = weeklyKpis(s, { ...tally, lostOrders, shortParts, production });
  s.kpiHistory.push(kpis);

  // ----- Open week W + 1 -----
  s.week = W + 1;
  receiveInbound(s, supply, events);
  correctDisputedInvoices(s, events);
  customerWeek(s, events);
  generateDemand(s, demand, events);
  refreshMatches(s);
  if (s.config.autoReorder) autoReorder(s, events);

  s.rng = { supply: supply.seed, demand: demand.seed };
  s.events.push(...events);
  return { state: s, events };
}

/** Run several weeks with no player actions (used by tests and scenario previews). */
export function advanceWeeks(state: SimState, weeks: number): StepResult {
  let current = state;
  const all: SimEvent[] = [];
  for (let i = 0; i < weeks; i++) {
    const r = advanceWeek(current);
    current = r.state;
    all.push(...r.events);
  }
  return { state: current, events: all };
}

/** Accounts payable pays every matched invoice that is due. Variances still wait for a person. */
function autoPay(s: SimState, events: SimEvent[]): void {
  for (const inv of s.docs.invoices) {
    if (inv.paid || inv.posted === false || inv.matchStatus !== 'matched' || inv.dueWeek > s.week) continue;
    s.finance.cash -= inv.total;
    s.finance.ledger.push({ week: s.week, category: 'purchase', amount: -inv.total, memo: `Paid ${inv.id}`, ref: inv.id });
    inv.paid = true;
    inv.paidWeek = s.week;
    const po = s.docs.pos.find((p) => p.id === inv.poId);
    if (po?.status === 'received' && s.docs.invoices.filter((i) => i.poId === po.id).every((i) => i.paid)) po.status = 'closed';
    events.push({ week: s.week, kind: 'info', text: `Accounts payable paid ${inv.id} on its due date.`, ref: inv.id });
  }
}

function chargeLateFees(s: SimState, events: SimEvent[]): void {
  for (const inv of s.docs.invoices) {
    if (inv.paid || inv.lateFeeCharged || inv.matchStatus === 'disputed' || s.week < inv.dueWeek) continue;
    const fee = round2(inv.total * s.config.lateFeeRate);
    inv.lateFeeCharged = true;
    s.audit.invoicesPastDue += 1;
    s.finance.cash -= fee;
    s.finance.ledger.push({ week: s.week, category: 'late_fee', amount: -fee, memo: `Late fee ${inv.id}`, ref: inv.id });
    events.push({ week: s.week, kind: 'bad', text: `${inv.id} went past due. The vendor charged a $${fee.toFixed(0)} late fee.`, ref: inv.id });
  }
}

function chargeWeeklyCosts(s: SimState): void {
  const holding = round2(inventoryValue(s) * s.config.holdingRatePerWeek);
  if (holding > 0) {
    s.finance.cash -= holding;
    s.finance.ledger.push({ week: s.week, category: 'holding', amount: -holding, memo: 'Inventory holding cost' });
  }
  if (s.config.weeklyOverhead > 0) {
    s.finance.cash -= s.config.weeklyOverhead;
    s.finance.ledger.push({ week: s.week, category: 'overhead', amount: -s.config.weeklyOverhead, memo: 'Rent, wages and utilities' });
  }
}

function receiveInbound(s: SimState, rng: Rng, events: SimEvent[]): void {
  for (const po of s.docs.pos) {
    if (po.status !== 'open' || po.expectedWeek > s.week) continue;
    const vendor = getVendor(s, po.vendorId);

    if (!po.lockedArrival && !po.delayRolled) {
      po.delayRolled = true;
      // A stale supplier record: the PO was promised on the planned delivery time, but the goods follow the real one.
      const realArrival = po.week + (vendor.actualLeadTimeWeeks ?? 0);
      if (realArrival > s.week) {
        po.expectedWeek = realArrival;
        events.push({
          week: s.week,
          kind: 'bad',
          text: `${vendor.name} has not shipped ${po.id}, due this week. They take ${vendor.actualLeadTimeWeeks} weeks, but the supplier record says ${vendor.leadTimeWeeks}. Now expected in week ${realArrival}.`,
          ref: po.id,
        });
        continue;
      }
      if (!rng.chance(vendor.onTimeRate)) {
        const delay = rng.int(1, 2);
        po.expectedWeek = s.week + delay;
        events.push({
          week: s.week,
          kind: 'bad',
          text: `${vendor.name} is late on ${po.id}. Now expected in week ${po.expectedWeek}.`,
          ref: po.id,
        });
        continue;
      }
    }

    const shipmentId = nextId(s, 'shp');
    const lines = po.lines.map((l) => {
      let damaged = 0;
      for (let i = 0; i < l.qty; i++) if (!rng.chance(vendor.qualityRate)) damaged += 1;
      return { materialId: l.materialId, qtyShipped: l.qty, qtyDamaged: damaged };
    });
    s.docs.shipments.push({ id: shipmentId, poId: po.id, vendorId: vendor.id, week: s.week, lines, received: false });
    po.status = 'shipped';
    const late = s.week > po.dueWeek;
    events.push({
      week: s.week,
      kind: late ? 'warning' : 'info',
      text: `${vendor.name} delivered ${po.id}${late ? ` (${s.week - po.dueWeek} week late)` : ''}. It is on the receiving dock.`,
      ref: shipmentId,
    });

    // The vendor bills for what it shipped, sometimes at the wrong price.
    const terms = termsInWeeks(vendor.paymentTerms);
    const overbill = rng.chance(vendor.invoiceErrorRate);
    const invLines = po.lines.map((l) => ({
      materialId: l.materialId,
      qty: l.qty,
      unitPrice: overbill ? round2(l.unitPrice * 1.08) : l.unitPrice,
    }));
    const invId = nextId(s, 'inv');
    s.docs.invoices.push({
      id: invId,
      poId: po.id,
      vendorId: vendor.id,
      week: s.week,
      dueWeek: s.week + terms.dueInWeeks,
      discountWeek: terms.discountInWeeks !== undefined ? s.week + terms.discountInWeeks : undefined,
      discountRate: terms.discountRate,
      lines: invLines,
      total: lineTotal(invLines),
      matchStatus: 'awaiting_receipt',
      matchNotes: ['No goods receipt posted yet.'],
      paid: false,
      ...(s.config.manualInvoiceEntry ? { posted: false } : {}),
    });
    events.push({
      week: s.week,
      kind: 'info',
      text: s.config.manualInvoiceEntry
        ? `${vendor.name} sent invoice ${invId}. It is waiting in accounts payable to be posted.`
        : `${vendor.name} sent invoice ${invId}.`,
      ref: invId,
    });

    if (s.config.autoReceive) postReceipt(s, shipmentId, events);
  }
}

function correctDisputedInvoices(s: SimState, events: SimEvent[]): void {
  for (const inv of s.docs.invoices) {
    if (inv.matchStatus !== 'disputed' || inv.paid || (inv.disputedWeek ?? s.week) >= s.week) continue;
    const po = s.docs.pos.find((p) => p.id === inv.poId);
    if (!po) continue;
    const good = receivedGoodQty(s, po.id);
    inv.lines = inv.lines.map((l) => {
      const poLine = po.lines.find((p) => p.materialId === l.materialId);
      return {
        materialId: l.materialId,
        qty: Math.min(l.qty, good[l.materialId] ?? 0),
        unitPrice: poLine ? poLine.unitPrice : l.unitPrice,
      };
    });
    inv.total = lineTotal(inv.lines);
    inv.matchStatus = 'awaiting_receipt';
    inv.dueWeek = Math.max(inv.dueWeek, s.week + 1);
    inv.lateFeeCharged = false;
    const r = matchInvoice(s, inv);
    inv.matchStatus = r.status;
    inv.matchNotes = r.notes;
    events.push({ week: s.week, kind: 'good', text: `The vendor sent a corrected ${inv.id} for $${inv.total.toFixed(0)}.`, ref: inv.id });
  }
}

function generateDemand(s: SimState, rng: Rng, events: SimEvent[]): void {
  for (const stream of s.config.demand) {
    const material = getMaterial(s, stream.materialId);
    const swing = 1 + stream.variability * (2 * rng.next() - 1);
    let units = Math.max(0, Math.round(stream.meanPerWeek * swing));
    let orders = 0;
    while (units > 0) {
      const size = Math.min(units, Math.max(1, Math.round(stream.orderSize * (0.6 + 0.8 * rng.next()))));
      units -= size;
      orders += 1;
      s.docs.salesOrders.push({
        id: nextId(s, 'so'),
        customerId: rng.pick(stream.customerIds),
        week: s.week,
        requestedWeek: s.week + s.config.customerLeadWeeks,
        lines: [{ materialId: material.id, qty: size, unitPrice: material.salesPrice ?? 0 }],
        status: 'open',
      });
    }
    if (orders) {
      events.push({
        week: s.week,
        kind: 'info',
        text: `${orders} new customer order(s) for ${material.name.toLowerCase()}s, due in week ${s.week + s.config.customerLeadWeeks}.`,
      });
    }
  }
}
