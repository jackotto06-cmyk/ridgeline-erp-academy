// Order-to-cash: availability check, shipping, proof of delivery, customer
// billing and payment, and customer claims (over, short and damaged).
//
// Two modes:
// - Automatic (the default, used by Module 2 and the decision activities): at the
//   end of each week the warehouse ships due orders by itself, following the
//   order policy (ship in full only or allow partials, and which customer goes first).
// - Manual (`config.manualOrderToCash`, used by Workbench labs): nothing ships until
//   someone creates a delivery, posts goods issue and bills the customer.

import type { CustomerBill, OutboundDelivery, SalesOrder, SimEvent, SimState } from '../types';
import { getMaterial, lineTotal, round2 } from '../state';

export function available(state: SimState, materialId: string): number {
  const rec = state.inventory[materialId];
  return rec ? rec.onHand - rec.reserved : 0;
}

/** Units ordered on a sales order (all lines). */
export function orderQty(order: SalesOrder): number {
  return order.lines.reduce((s, l) => s + l.qty, 0);
}

/** Units already shipped on a sales order. */
export function shippedQty(order: SalesOrder): number {
  if (order.shipments) return order.shipments.reduce((s, x) => s + x.qty, 0);
  return order.status === 'shipped' ? order.shippedQty ?? orderQty(order) : 0;
}

/** Units still to ship. */
export function openQty(order: SalesOrder): number {
  return order.status === 'open' ? Math.max(0, orderQty(order) - shippedQty(order)) : 0;
}

/** Units that had shipped by the end of a given week. */
export function unitsShippedBy(order: SalesOrder, week: number): number {
  if (order.shipments) return order.shipments.filter((x) => x.week <= week).reduce((s, x) => s + x.qty, 0);
  return order.shippedWeek !== undefined && order.shippedWeek <= week ? order.shippedQty ?? orderQty(order) : 0;
}

/** On time and in full: every unit left by the requested week. */
export function isOnTimeInFull(order: SalesOrder): boolean {
  return unitsShippedBy(order, order.requestedWeek) >= orderQty(order);
}

/** Can this order ship in full right now? */
export function availabilityCheck(state: SimState, order: SalesOrder): boolean {
  // Single-line orders are the norm; for those, only the quantity still to ship matters.
  if (order.lines.length === 1) return available(state, order.lines[0].materialId) >= orderQty(order) - shippedQty(order);
  const needed: Record<string, number> = {};
  for (const l of order.lines) needed[l.materialId] = (needed[l.materialId] ?? 0) + l.qty;
  return Object.entries(needed).every(([id, qty]) => available(state, id) >= qty);
}

/** Record that units left the warehouse for a sales order. Mutates the order. */
export function recordShipment(order: SalesOrder, week: number, qty: number): void {
  const before = order.shipments ?? (order.shippedQty ? [{ week: order.shippedWeek ?? week, qty: order.shippedQty }] : []);
  order.shipments = [...before, { week, qty }];
  order.shippedQty = shippedQty(order);
  order.shippedWeek = week;
  if (order.shippedQty >= orderQty(order)) order.status = 'shipped';
}

export type ShipTally = { revenue: number; cogs: number };

export const customerName = (state: SimState, id: string) => state.master.customers.find((c) => c.id === id)?.name ?? id;

/**
 * Automatic mode: ship every open order that is due (requested week now or earlier).
 * Priority customer first, then oldest first. In full only, unless partial shipments are on.
 * Mutates the draft state.
 */
export function shipDueOrders(state: SimState, events: SimEvent[]): ShipTally {
  const tally: ShipTally = { revenue: 0, cogs: 0 };
  const prio = state.config.priorityCustomerId;
  const due = state.docs.salesOrders
    .filter((o) => o.status === 'open' && o.requestedWeek <= state.week)
    .sort(
      (a, b) =>
        Number(b.customerId === prio) - Number(a.customerId === prio) ||
        a.requestedWeek - b.requestedWeek ||
        a.id.localeCompare(b.id),
    );

  for (const order of due) {
    const remaining = orderQty(order) - shippedQty(order);
    let qty = remaining;
    if (!availabilityCheck(state, order)) {
      if (!state.config.partialShipments || order.lines.length !== 1) continue;
      qty = Math.max(0, Math.min(remaining, available(state, order.lines[0].materialId)));
      if (!qty) continue;
    }
    let amount: number;
    if (order.lines.length === 1) {
      const line = order.lines[0];
      state.inventory[line.materialId].onHand -= qty;
      tally.cogs += qty * getMaterial(state, line.materialId).standardCost;
      amount = round2(qty * line.unitPrice);
    } else {
      for (const l of order.lines) {
        state.inventory[l.materialId].onHand -= l.qty;
        tally.cogs += l.qty * getMaterial(state, l.materialId).standardCost;
      }
      amount = lineTotal(order.lines);
    }
    const hadShipped = shippedQty(order) > 0;
    tally.revenue += amount;
    recordShipment(order, state.week, qty);
    state.finance.cash += amount;
    state.finance.ledger.push({ week: state.week, category: 'sales', amount, memo: `Shipped ${order.id}`, ref: order.id });
    const late = state.week > order.requestedWeek;
    const complete = order.status === 'shipped';
    events.push({
      week: state.week,
      kind: complete && !late && !hadShipped ? 'good' : 'warning',
      text: !complete
        ? `${order.id} shipped partially: ${qty} of ${orderQty(order)} units for ${customerName(state, order.customerId)}. The rest is a backorder.`
        : hadShipped
          ? `${order.id} is complete: the last ${qty} units shipped${late ? `, ${state.week - order.requestedWeek} week(s) late` : ''}.`
          : late
            ? `${order.id} shipped ${state.week - order.requestedWeek} week(s) late (${qty} units).`
            : `${order.id} shipped on time and in full (${qty} units).`,
      ref: order.id,
    });
  }

  for (const order of due) {
    if (order.status === 'open' && order.requestedWeek === state.week && shippedQty(order) === 0) {
      events.push({
        week: state.week,
        kind: 'bad',
        text: `${order.id} could not ship: not enough finished bikes. It is now a backorder.`,
        ref: order.id,
      });
    }
  }
  return tally;
}

/** Cancel orders that are too far past their requested week. Returns how many. */
export function cancelStaleOrders(state: SimState, events: SimEvent[]): number {
  let lost = 0;
  for (const order of state.docs.salesOrders) {
    if (order.status !== 'open') continue;
    // An order with a delivery already picked is on its way out; the customer waits for it.
    if (state.docs.deliveries.some((d) => d.soId === order.id && !d.goodsIssued)) continue;
    if (state.week - order.requestedWeek >= state.config.cancelAfterWeeksLate) {
      order.status = 'cancelled';
      lost += 1;
      const part = shippedQty(order);
      events.push({
        week: state.week,
        kind: 'bad',
        text: part
          ? `${customerName(state, order.customerId)} cancelled the rest of ${order.id} after waiting ${state.week - order.requestedWeek} weeks. Only ${part} of ${orderQty(order)} units were sold.`
          : `${customerName(state, order.customerId)} cancelled ${order.id} after waiting ${state.week - order.requestedWeek} weeks. Sale lost.`,
        ref: order.id,
      });
    }
  }
  return lost;
}

// ---------- Manual mode ----------

/** Units of a sales order already on a delivery (picked or issued). */
export function deliveredQty(state: SimState, soId: string): number {
  return state.docs.deliveries
    .filter((d) => d.soId === soId)
    .reduce((s, d) => s + d.lines.reduce((a, l) => a + l.qty, 0), 0);
}

/** Units on a sales order that still need a delivery. */
export function undeliveredQty(state: SimState, order: SalesOrder): number {
  return order.status === 'open' ? Math.max(0, orderQty(order) - deliveredQty(state, order.id)) : 0;
}

/** What the customer signed for that differs from what was shipped. */
export function podDeviation(delivery: OutboundDelivery): { short: number; damaged: number; over: number } {
  if (!delivery.pod) return { short: 0, damaged: 0, over: 0 };
  let short = 0;
  let damaged = 0;
  let over = 0;
  for (const l of delivery.lines) {
    const p = delivery.pod.lines.find((x) => x.materialId === l.materialId);
    const received = p?.qtyReceived ?? 0;
    if (received < l.qty) short += l.qty - received;
    if (received > l.qty) over += received - l.qty;
    damaged += p?.qtyDamaged ?? 0;
  }
  return { short, damaged, over };
}

/** Units of a claim that the proof of delivery backs up. */
export function provableQty(state: SimState, claim: { deliveryId?: string; reason: 'short' | 'damaged' | 'over' }): number {
  const d = state.docs.deliveries.find((x) => x.id === claim.deliveryId);
  return d ? podDeviation(d)[claim.reason] : 0;
}

/** Credit memos not yet settled for a sales order. */
export function openCredits(state: SimState, soId: string): CustomerBill[] {
  return state.docs.bills.filter((b) => b.kind === 'credit_memo' && b.soId === soId && !b.cleared);
}

/**
 * Customers confirm receipt the week after goods issue (proof of delivery), and pay
 * invoices on their due week, net of any credit memos. Mutates the draft state.
 */
export function customerWeek(state: SimState, events: SimEvent[]): void {
  for (const d of state.docs.deliveries) {
    if (!d.goodsIssued || d.pod || (d.giWeek ?? state.week) >= state.week) continue;
    d.pod = { week: state.week, lines: d.lines.map((l) => ({ materialId: l.materialId, qtyReceived: l.qty, qtyDamaged: 0 })) };
    events.push({ week: state.week, kind: 'info', text: `${customerName(state, d.customerId)} signed the proof of delivery for ${d.id}: everything arrived.`, ref: d.id });
  }
  for (const inv of state.docs.bills) {
    if (inv.kind !== 'invoice' || inv.cleared || inv.dueWeek > state.week) continue;
    const credits = openCredits(state, inv.soId);
    const net = round2(inv.total - credits.reduce((s, c) => s + c.total, 0));
    inv.cleared = true;
    inv.clearedWeek = state.week;
    for (const c of credits) {
      c.cleared = true;
      c.clearedWeek = state.week;
    }
    state.finance.cash += net;
    state.finance.ledger.push({ week: state.week, category: 'sales', amount: net, memo: `Customer payment ${inv.id}`, ref: inv.id });
    events.push({
      week: state.week,
      kind: 'good',
      text: credits.length
        ? `${customerName(state, inv.customerId)} paid ${inv.id}: $${net.toFixed(0)}, the invoice less the credit memo.`
        : `${customerName(state, inv.customerId)} paid ${inv.id}: $${net.toFixed(0)}.`,
      ref: inv.id,
    });
  }
}

/** Cost of goods sold booked this week by manual goods issues. */
export function manualCogs(state: SimState): number {
  let cogs = 0;
  for (const d of state.docs.deliveries) {
    if (!d.goodsIssued || d.giWeek !== state.week) continue;
    for (const l of d.lines) cogs += l.qty * getMaterial(state, l.materialId).standardCost;
  }
  return cogs;
}

/** Customer invoices (positive) and credit memos (negative) dated this week. */
export function billedThisWeek(state: SimState, kind: CustomerBill['kind']): number {
  return round2(state.docs.bills.filter((b) => b.kind === kind && b.week === state.week).reduce((s, b) => s + b.total, 0));
}
