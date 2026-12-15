import type { LedgerCategory, ProductionWeek, SimState, WeeklyKpis } from './types';
import { inventoryValue, round2 } from './state';
import { isOnTimeInFull, orderQty, unitsShippedBy } from './processes/orderToCash';

// Purchases are not a cost when paid: they become inventory, and turn into cost
// (cost of goods sold) when a bike ships. This keeps "pay later" from looking cheaper.
const COST_CATEGORIES: LedgerCategory[] = [
  'discount',
  'expedite',
  'holding',
  'overhead',
  'late_fee',
  'overpayment',
  'scrap',
  'ordering',
  'overtime',
];

/** KPIs for the week that just finished. Call after shipping, before the week advances. */
export function weeklyKpis(
  state: SimState,
  tally: { revenue: number; cogs: number; lostOrders: number; shortParts?: string[]; production?: ProductionWeek },
): WeeklyKpis {
  const week = state.week;
  const due = state.docs.salesOrders.filter((o) => o.requestedWeek === week);
  // On time and in full: every unit of the order left by its requested week. A partial
  // shipment counts toward fill rate (units) but fails OTIF (orders).
  const onTime = due.filter(isOnTimeInFull);
  const unitsDue = due.reduce((s, o) => s + orderQty(o), 0);
  const unitsOnTime = due.reduce((s, o) => s + Math.min(orderQty(o), unitsShippedBy(o, o.requestedWeek)), 0);
  const invValue = round2(inventoryValue(state));
  const totalCost =
    tally.cogs -
    state.finance.ledger
      .filter((e) => e.week === week && COST_CATEGORIES.includes(e.category))
      .reduce((s, e) => s + e.amount, 0);

  return {
    week,
    otif: due.length ? onTime.length / due.length : null,
    ordersDue: due.length,
    ordersOnTimeInFull: onTime.length,
    unitsDue,
    unitsShippedOnTime: unitsOnTime,
    fillRate: unitsDue ? unitsOnTime / unitsDue : null,
    inventoryValue: invValue,
    inventoryTurns: invValue > 0 ? round2((tally.cogs * 52) / invValue) : 0,
    revenue: round2(tally.revenue),
    totalCost: round2(totalCost),
    cash: round2(state.finance.cash),
    lostOrders: tally.lostOrders,
    shortParts: tally.shortParts ?? [],
    ...(tally.production ? { production: tally.production } : {}),
  };
}

export type RunSummary = {
  weeks: number;
  otif: number | null;
  fillRate: number | null;
  totalCost: number;
  revenue: number;
  avgInventoryValue: number;
  avgInventoryTurns: number;
  endingCash: number;
  lowestCash: number;
  lostOrders: number;
  /** Revenue minus total cost: the bottom line for the run. */
  profit: number;
  /** Production orders only: units scrapped, units built on overtime, and share of capacity used. */
  unitsScrapped: number;
  overtimeUnits: number;
  utilization: number | null;
};

/** Roll a run's weekly KPIs into one scorecard. */
export function summarizeRun(history: WeeklyKpis[]): RunSummary {
  const n = history.length;
  const sum = (f: (k: WeeklyKpis) => number) => history.reduce((s, k) => s + f(k), 0);
  const due = sum((k) => k.ordersDue);
  const unitsDue = sum((k) => k.unitsDue);
  const capacity = sum((k) => k.production?.capacity ?? 0);
  return {
    weeks: n,
    otif: due ? sum((k) => k.ordersOnTimeInFull) / due : null,
    fillRate: unitsDue ? sum((k) => k.unitsShippedOnTime) / unitsDue : null,
    totalCost: round2(sum((k) => k.totalCost)),
    revenue: round2(sum((k) => k.revenue)),
    avgInventoryValue: n ? round2(sum((k) => k.inventoryValue) / n) : 0,
    avgInventoryTurns: n ? round2(sum((k) => k.inventoryTurns) / n) : 0,
    endingCash: n ? history[n - 1].cash : 0,
    lowestCash: n ? Math.min(...history.map((k) => k.cash)) : 0,
    lostOrders: sum((k) => k.lostOrders),
    profit: round2(sum((k) => k.revenue) - sum((k) => k.totalCost)),
    unitsScrapped: sum((k) => k.production?.scrap ?? 0),
    overtimeUnits: sum((k) => k.production?.overtime ?? 0),
    utilization: capacity ? sum((k) => k.production?.started ?? 0) / capacity : null,
  };
}
