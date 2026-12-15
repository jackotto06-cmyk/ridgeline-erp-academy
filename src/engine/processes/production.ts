// Production. Two modes:
// - Simple assembly (Modules 2-4): each week the shop builds whatever open orders need,
//   limited by capacity and by the parts on hand.
// - Production orders (Module 5, config.productionOrders): the shop builds only against
//   released production orders, in due-date order, never before their start week. Each week it
//   confirms good units and scrap, and backflushes the components of every unit it started.

import type { ProductionOrder, ProductionWeek, SimEvent, SimState } from '../types';
import { getMaterial, round2 } from '../state';
import { shippedQty } from './orderToCash';

/** How many units of a finished good the components on hand allow. */
export function buildableFromParts(state: SimState, parentId: string): number {
  const bom = state.master.boms.find((b) => b.parentId === parentId);
  if (!bom) return 0;
  return Math.min(
    ...bom.lines.map((l) => Math.floor((state.inventory[l.componentId]?.onHand ?? 0) / l.qty)),
  );
}

/** Units needed for open orders plus the finished-goods target, minus what is on hand. */
export function buildNeed(state: SimState, parentId: string): number {
  // Units still to ship: partial shipments already left.
  const openQty = state.docs.salesOrders
    .filter((o) => o.status === 'open')
    .reduce((s, o) => {
      const units = o.lines.filter((l) => l.materialId === parentId).reduce((a, l) => a + l.qty, 0);
      return s + (o.lines.length === 1 ? Math.max(0, units - shippedQty(o)) : units);
    }, 0);
  const onHand = state.inventory[parentId]?.onHand ?? 0;
  return Math.max(0, openQty + state.config.finishedGoodsTarget - onHand);
}

/**
 * Assemble finished goods for this week. Mutates the draft state.
 * Returns units built and the parts that ran out and stopped assembly.
 */
export function assemble(state: SimState, events: SimEvent[]): { built: number; shortParts: string[] } {
  let capacity = state.config.assemblyCapacity;
  let totalBuilt = 0;
  const shortParts: string[] = [];
  for (const bom of state.master.boms) {
    const need = buildNeed(state, bom.parentId);
    const canBuild = buildableFromParts(state, bom.parentId);
    const qty = Math.min(need, canBuild, capacity);
    if (need > canBuild && canBuild < capacity) {
      for (const l of bom.lines) {
        const limit = Math.floor((state.inventory[l.componentId]?.onHand ?? 0) / l.qty);
        if (limit === canBuild && !shortParts.includes(l.componentId)) shortParts.push(l.componentId);
      }
    }
    if (qty > 0) {
      for (const l of bom.lines) state.inventory[l.componentId].onHand -= l.qty * qty;
      state.inventory[bom.parentId].onHand += qty;
      capacity -= qty;
      totalBuilt += qty;
      events.push({
        week: state.week,
        kind: 'info',
        text: `Assembled ${qty} ${getMaterial(state, bom.parentId).name.toLowerCase()}s.`,
      });
    }
    if (need > qty && canBuild < need && canBuild < state.config.assemblyCapacity) {
      const short = bom.lines
        .filter((l) => (state.inventory[l.componentId]?.onHand ?? 0) < l.qty)
        .map((l) => getMaterial(state, l.componentId).name.toLowerCase());
      if (short.length) {
        events.push({
          week: state.week,
          kind: 'warning',
          text: `Assembly stopped short: ran out of ${short.join(' and ')}.`,
        });
      }
    }
  }
  return { built: totalBuilt, shortParts };
}

// ---------- Production orders (Module 5) ----------

/** Units of a production order the shop has not started yet. */
export function toStart(po: ProductionOrder): number {
  return Math.max(0, po.qty - po.qtyGood - po.qtyScrap);
}

/** Scrap the shop will have made once this many units of an order are started: one in every 1 / scrapRate. */
export function scrapFor(state: SimState, started: number): number {
  const rate = state.config.scrapRate ?? 0;
  return rate > 0 ? Math.floor(started * rate + 1e-9) : 0;
}

/** Good units an order is expected to yield in total, after scrap. */
export function plannedYield(state: SimState, po: ProductionOrder): number {
  return po.qty - scrapFor(state, po.qty);
}

/** Good units still expected from an open order. */
export function expectedGood(state: SimState, po: ProductionOrder): number {
  if (po.status === 'completed' || po.status === 'cancelled') return 0;
  return Math.max(0, plannedYield(state, po) - po.qtyGood);
}

/**
 * Units to start so that `need` good units come out, given the scrap rate.
 * Need ÷ (1 − scrap rate), rounded up, then checked against the engine's own scrap count.
 */
export function qtyForYield(state: SimState, need: number): number {
  if (need <= 0) return 0;
  const rate = state.config.scrapRate ?? 0;
  let qty = rate > 0 && rate < 1 ? Math.ceil(need / (1 - rate) - 1e-9) : need;
  while (qty - scrapFor(state, qty) < need) qty += 1;
  return qty;
}

/** Regular capacity plus the overtime planned for each week. */
export function weeklyCapacity(state: SimState): number {
  return state.config.assemblyCapacity + Math.min(state.config.overtimeUnits ?? 0, state.config.overtimeCapacity ?? 0);
}

/** Component cost of one unit: what a scrapped unit throws away. */
export function componentCost(state: SimState, parentId: string): number {
  const bom = state.master.boms.find((b) => b.parentId === parentId);
  if (!bom) return getMaterial(state, parentId).standardCost;
  return round2(bom.lines.reduce((s, l) => s + l.qty * getMaterial(state, l.componentId).standardCost, 0));
}

const isOpen = (po: ProductionOrder) => po.status === 'created' || po.status === 'released';

/** The order the shop works in: earliest due week first, then earliest start, then oldest. */
export function dispatchOrder(orders: ProductionOrder[]): ProductionOrder[] {
  return [...orders].sort((a, b) => a.dueWeek - b.dueWeek || a.startWeek - b.startWeek || a.id.localeCompare(b.id));
}

export type CapacityWeek = {
  week: number;
  capacity: number;
  /** Units planned on each order this week. */
  load: { orderId: string; qty: number; released: boolean }[];
  /** Total units planned this week. */
  total: number;
};

export type ScheduledOrder = { orderId: string; finishWeek: number | null; late: boolean };

/**
 * Capacity plan: schedule every open production order forward from this week with the same
 * rule the shop uses (due date first, not before the start week, capacity per week). Parts are
 * ignored, like a capacity planning screen. Created orders are included so the planner sees
 * the load before releasing them.
 */
export function capacityPlan(state: SimState, weeks = 6): { weeks: CapacityWeek[]; orders: ScheduledOrder[] } {
  const W = state.week;
  const cap = weeklyCapacity(state);
  const open = dispatchOrder(state.docs.productionOrders.filter(isOpen));
  const left = new Map(open.map((po) => [po.id, toStart(po)]));
  const finish = new Map<string, number>();
  const out: CapacityWeek[] = [];
  // Schedule until every order is placed, then report the asked-for window.
  for (let week = W; week < W + 52 && (week < W + weeks || [...left.values()].some((q) => q > 0)); week++) {
    let room = cap;
    const load: CapacityWeek['load'] = [];
    for (const po of open) {
      const rest = left.get(po.id)!;
      if (rest <= 0 || po.startWeek > week || room <= 0) continue;
      const n = Math.min(rest, room);
      room -= n;
      left.set(po.id, rest - n);
      load.push({ orderId: po.id, qty: n, released: po.status === 'released' });
      if (rest - n === 0) finish.set(po.id, week);
    }
    if (week < W + weeks) out.push({ week, capacity: cap, load, total: cap - room });
  }
  return {
    weeks: out,
    orders: open.map((po) => {
      const f = toStart(po) === 0 ? W : finish.get(po.id) ?? null;
      return { orderId: po.id, finishWeek: f, late: f === null || f > po.dueWeek };
    }),
  };
}

/**
 * Run the shop for the week on released production orders. Mutates the draft state:
 * confirms good units and scrap, backflushes components, posts finished goods to stock,
 * charges overtime and writes off scrap.
 */
export function runProduction(state: SimState, events: SimEvent[]): { shortParts: string[]; production: ProductionWeek } {
  const W = state.week;
  const regular = state.config.assemblyCapacity;
  const capacity = weeklyCapacity(state);
  let room = capacity;
  let good = 0;
  let scrap = 0;
  const shortParts: string[] = [];

  for (const po of dispatchOrder(state.docs.productionOrders.filter((p) => p.status === 'released'))) {
    const rest = toStart(po);
    if (rest <= 0 || po.startWeek > W) continue;
    const bom = state.master.boms.find((b) => b.parentId === po.materialId);
    if (!bom) continue;
    const parts = buildableFromParts(state, po.materialId);
    const n = Math.min(rest, room, parts);
    if (parts < Math.min(rest, room)) {
      for (const l of bom.lines) {
        const limit = Math.floor((state.inventory[l.componentId]?.onHand ?? 0) / l.qty);
        if (limit === parts && !shortParts.includes(l.componentId)) shortParts.push(l.componentId);
      }
    }
    if (n <= 0) continue;

    const scrapNow = Math.min(n, scrapFor(state, po.qtyGood + po.qtyScrap + n) - po.qtyScrap);
    const goodNow = n - scrapNow;
    // Backflush: every unit started uses its components, whether it passes inspection or not.
    for (const l of bom.lines) state.inventory[l.componentId].onHand -= l.qty * n;
    state.inventory[po.materialId].onHand += goodNow;
    po.qtyGood += goodNow;
    po.qtyScrap += scrapNow;
    po.confirmations.push({ week: W, good: goodNow, scrap: scrapNow });
    room -= n;
    good += goodNow;
    scrap += scrapNow;
    const name = getMaterial(state, po.materialId).name.toLowerCase();
    events.push({
      week: W,
      kind: 'info',
      text: `${po.id}: confirmed ${goodNow} ${name}s${scrapNow ? ` and ${scrapNow} scrapped at final inspection` : ''}. Components for all ${n} were backflushed.`,
      ref: po.id,
    });
    if (scrapNow) {
      const value = round2(scrapNow * componentCost(state, po.materialId));
      state.finance.ledger.push({ week: W, category: 'scrap', amount: -value, memo: `Scrap on ${po.id}`, ref: po.id });
    }
    if (toStart(po) === 0) {
      po.status = 'completed';
      po.completedWeek = W;
      const short = po.qtyGood < po.qty;
      events.push({
        week: W,
        kind: W > po.dueWeek ? 'warning' : 'good',
        text: `${po.id} is complete: ${po.qtyGood} good ${name}s from ${po.qty} started${short ? `, ${po.qtyScrap} lost to scrap` : ''}${W > po.dueWeek ? `, ${W - po.dueWeek} week late` : ''}.`,
        ref: po.id,
      });
    }
  }

  const started = capacity - room;
  const overtime = Math.max(0, started - regular);
  if (overtime > 0) {
    const cost = round2(overtime * (state.config.overtimeCostPerUnit ?? 0));
    if (cost > 0) {
      state.finance.cash -= cost;
      state.finance.ledger.push({ week: W, category: 'overtime', amount: -cost, memo: `Overtime for ${overtime} units` });
    }
    events.push({ week: W, kind: 'info', text: `The shop built ${overtime} units on overtime${cost ? ` ($${cost.toFixed(0)})` : ''}.` });
  }

  if (shortParts.length) {
    events.push({
      week: W,
      kind: 'warning',
      text: `Production stopped short: ran out of ${shortParts.map((id) => getMaterial(state, id).name.toLowerCase()).join(' and ')}.`,
    });
  }

  const behind = state.docs.productionOrders.filter((p) => isOpen(p) && p.dueWeek <= W).reduce((s, p) => s + toStart(p), 0);
  if (behind > 0) {
    events.push({ week: W, kind: 'bad', text: `The shop is behind: ${behind} units on production orders due by week ${W} are not built yet.` });
  }
  return { shortParts, production: { started, good, scrap, capacity, overtime, behind } };
}
