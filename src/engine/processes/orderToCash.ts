// Order-to-cash basics: availability check, shipping in full, and cancelling
// orders that have waited too long. Module 3 will build on this.

import type { SalesOrder, SimEvent, SimState } from '../types';
import { getMaterial, lineTotal } from '../state';

export function available(state: SimState, materialId: string): number {
  const rec = state.inventory[materialId];
  return rec ? rec.onHand - rec.reserved : 0;
}

/** Can this order ship in full right now? */
export function availabilityCheck(state: SimState, order: SalesOrder): boolean {
  const needed: Record<string, number> = {};
  for (const l of order.lines) needed[l.materialId] = (needed[l.materialId] ?? 0) + l.qty;
  return Object.entries(needed).every(([id, qty]) => available(state, id) >= qty);
}

export type ShipTally = { revenue: number; cogs: number };

/**
 * Ship every open order that is due (requested week now or earlier), oldest first,
 * but only in full. Mutates the draft state.
 */
export function shipDueOrders(state: SimState, events: SimEvent[]): ShipTally {
  const tally: ShipTally = { revenue: 0, cogs: 0 };
  const due = state.docs.salesOrders
    .filter((o) => o.status === 'open' && o.requestedWeek <= state.week)
    .sort((a, b) => a.requestedWeek - b.requestedWeek || a.id.localeCompare(b.id));

  for (const order of due) {
    if (!availabilityCheck(state, order)) continue;
    let qty = 0;
    for (const l of order.lines) {
      state.inventory[l.materialId].onHand -= l.qty;
      tally.cogs += l.qty * getMaterial(state, l.materialId).standardCost;
      qty += l.qty;
    }
    const amount = lineTotal(order.lines);
    tally.revenue += amount;
    order.status = 'shipped';
    order.shippedWeek = state.week;
    order.shippedQty = qty;
    state.finance.cash += amount;
    state.finance.ledger.push({ week: state.week, category: 'sales', amount, memo: `Shipped ${order.id}`, ref: order.id });
    const late = state.week > order.requestedWeek;
    events.push({
      week: state.week,
      kind: late ? 'warning' : 'good',
      text: late
        ? `${order.id} shipped ${state.week - order.requestedWeek} week(s) late (${qty} units).`
        : `${order.id} shipped on time and in full (${qty} units).`,
      ref: order.id,
    });
  }

  for (const order of due) {
    if (order.status === 'open' && order.requestedWeek === state.week) {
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
    if (state.week - order.requestedWeek >= state.config.cancelAfterWeeksLate) {
      order.status = 'cancelled';
      lost += 1;
      const customer = state.master.customers.find((c) => c.id === order.customerId);
      events.push({
        week: state.week,
        kind: 'bad',
        text: `${customer?.name ?? 'A customer'} cancelled ${order.id} after waiting ${state.week - order.requestedWeek} weeks. Sale lost.`,
        ref: order.id,
      });
    }
  }
  return lost;
}
