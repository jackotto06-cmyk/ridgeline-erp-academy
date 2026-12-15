// Turns simulation results into activity scores.

import { summarizeRun, type SimState } from '../engine';
import type { KpiTarget, RecordAuditActivity, RunTheBusinessActivity } from './schema';

export type TargetResult = KpiTarget & { actual: number; met: boolean };

export function kpiValue(kpi: KpiTarget['kpi'], state: SimState): number {
  const sum = summarizeRun(state.kpiHistory);
  switch (kpi) {
    case 'otif':
      return sum.otif ?? 1;
    case 'fillRate':
      return sum.fillRate ?? 1;
    case 'totalCost':
      return sum.totalCost;
    case 'lowestCash':
      return sum.lowestCash;
    case 'endingCash':
      return sum.endingCash;
    case 'avgInventoryValue':
      return sum.avgInventoryValue;
    case 'lostOrders':
      return sum.lostOrders;
    case 'invoicesPaidUnmatched':
      return state.audit.invoicesPaidUnmatched;
    case 'posWithoutRequisition':
      return state.audit.posWithoutRequisition;
    case 'invoicesPastDue':
      return state.audit.invoicesPastDue;
    case 'profit':
      return sum.profit;
    case 'overtimeCost':
      return -state.finance.ledger.filter((e) => e.category === 'overtime').reduce((s, e) => s + e.amount, 0);
    case 'unitsScrapped':
      return sum.unitsScrapped;
    case 'orderingCost':
      return -state.finance.ledger.filter((e) => e.category === 'ordering').reduce((s, e) => s + e.amount, 0);
  }
}

export function scoreRun(activity: RunTheBusinessActivity, state: SimState): { points: number; results: TargetResult[] } {
  const results = activity.kpiTargets.map((t) => {
    const actual = kpiValue(t.kpi, state);
    const met = t.op === '>=' ? actual >= t.value - 1e-9 : actual <= t.value + 1e-9;
    return { ...t, actual, met };
  });
  const earned = results.filter((r) => r.met).reduce((s, r) => s + r.points, 0);
  const possible = results.reduce((s, r) => s + r.points, 0);
  return { points: Math.round((earned / possible) * activity.scoring.maxPoints), results };
}

/** Process-order score: share of steps in the right position. */
export function scoreOrder(order: string[], correct: string[], maxPoints: number): number {
  const right = order.filter((id, i) => correct[i] === id).length;
  return Math.round((right / correct.length) * maxPoints);
}

/** Record-audit score: share of records judged correctly. */
export function scoreAudit(activity: RecordAuditActivity, answers: Record<string, string>): number {
  const right = activity.cases.filter((c) => answers[c.id] === c.answer).length;
  return Math.round((right / activity.cases.length) * activity.scoring.maxPoints);
}
