// Helpers that run engine scenarios for the UI.

import {
  advanceWeeks,
  applyAction,
  createInitialState,
  summarizeRun,
  type Action,
  type RunSummary,
  type ScenarioSpec,
  type SimEvent,
  type SimState,
} from '../../engine';
import { getScenario, masterData } from '../../content/loader';

export function startScenario(scenarioId: string): SimState {
  return createInitialState(masterData, getScenario(scenarioId) as ScenarioSpec);
}

/** Purchase spend committed on POs that were not cancelled. */
export function committedSpend(state: SimState): number {
  return state.docs.pos
    .filter((p) => p.status !== 'cancelled')
    .reduce((s, p) => s + p.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0), 0);
}

export type OptionOutcome = {
  state: SimState;
  events: SimEvent[];
  summary: RunSummary;
  /** Extra money this decision cost: fees, credits given to customers, plus change in committed purchase spend. */
  decisionCost: number;
  /** Ordering plus holding cost over the simulated weeks, for order-sizing decisions. */
  stockingCost: number;
  /** For shop-floor decisions: the decision cost plus overtime, scrap and holding over the simulated weeks. */
  operatingCost: number;
};

export function simulateDecision(scenarioId: string, actions: Action[], weeks: number): OptionOutcome {
  const start = startScenario(scenarioId);
  let s = start;
  const events: SimEvent[] = [];
  for (const a of actions) {
    const r = applyAction(s, a);
    if (r.error) throw new Error(r.error);
    s = r.state;
    events.push(...r.events);
  }
  const fees = s.finance.ledger.filter((e) => e.category === 'expedite').reduce((t, e) => t - e.amount, 0);
  const credits = (st: SimState) => st.docs.bills.filter((b) => b.kind === 'credit_memo').reduce((t, b) => t + b.total, 0);
  const decisionCost = fees + credits(s) - credits(start) + committedSpend(s) - committedSpend(start);
  const run = advanceWeeks(s, weeks);
  events.push(...run.events);
  const stockingCost = -run.state.finance.ledger
    .filter((e) => e.week >= s.week && (e.category === 'ordering' || e.category === 'holding'))
    .reduce((t, e) => t + e.amount, 0);
  const runCost = (cats: string[]) =>
    -run.state.finance.ledger.filter((e) => e.week >= s.week && cats.includes(e.category)).reduce((t, e) => t + e.amount, 0);
  const operatingCost = decisionCost + runCost(['overtime', 'scrap', 'holding']);
  return {
    state: run.state,
    events,
    summary: summarizeRun(run.state.kpiHistory),
    decisionCost,
    stockingCost: Math.round(stockingCost * 100) / 100,
    operatingCost: Math.round(operatingCost * 100) / 100,
  };
}

export function groupByWeek(events: SimEvent[]): [number, SimEvent[]][] {
  const map = new Map<number, SimEvent[]>();
  for (const e of events) map.set(e.week, [...(map.get(e.week) ?? []), e]);
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}
