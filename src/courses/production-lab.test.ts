// The production orders lab can be finished both ways the hint offers: overtime, or building ahead.

import { describe, expect, it } from 'vitest';
import { advanceWeeks, applyAction, type Action, type ScenarioSpec, type SimState } from '../engine';
import { getScenario, labs, masterData } from '../content/loader';
import { createLabState, evaluateLab } from './lab';
import { docNo, parseDocNo } from './docNo';

const act = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

function planAndConvert() {
  const lab = labs.get('prod-lab')!;
  let s = createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData);
  s = act(s, { type: 'runMrp', materialId: 'BIKE-CITY' });
  const plos = s.docs.plannedOrders.filter((p) => p.kind === 'production' && p.status === 'open');
  expect(plos.map((p) => [p.week, p.qty])).toEqual([[6, 20], [7, 40]]);
  for (const p of plos) s = act(s, { type: 'convertPlannedOrder', plannedOrderId: p.id });
  return { lab, s };
}

const ORDERED = ['mrp-list', 'capacity'];

describe('production orders lab', () => {
  it('starts with nothing done, and converting alone leaves week 7 overloaded', () => {
    const { lab, s } = planAndConvert();
    const r = evaluateLab(lab, s, ORDERED);
    expect(r.done.schedule).toBe(false);
    expect(r.complete).toBe(false);
  });

  it('can be finished with overtime', () => {
    let { lab, s } = planAndConvert();
    s = act(s, { type: 'setOvertime', units: 10 });
    for (const o of s.docs.productionOrders) s = act(s, { type: 'releaseProductionOrder', orderId: o.id });
    const r = evaluateLab(lab, s, ORDERED);
    expect(r.done).toEqual(Object.fromEntries(lab.tasks.map((t) => [t.id, true])));
    expect(r.points).toBe(100);
    // And the bikes really ship on time.
    const after = advanceWeeks(s, 3).state;
    expect(after.docs.salesOrders.every((o) => o.status === 'shipped' && o.shippedWeek! <= o.requestedWeek)).toBe(true);
  });

  it('can be finished by building ahead', () => {
    let { lab, s } = planAndConvert();
    const big = s.docs.productionOrders.find((o) => o.qty === 40)!;
    s = act(s, { type: 'cancelProductionOrder', orderId: big.id });
    s = act(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 40, startWeek: 5, dueWeek: 7 });
    for (const o of s.docs.productionOrders.filter((p) => p.status === 'created')) s = act(s, { type: 'releaseProductionOrder', orderId: o.id });
    expect(evaluateLab(lab, s, ORDERED).complete).toBe(true);
    expect(s.finance.ledger.some((e) => e.category === 'overtime')).toBe(false);
  });

  it('shows production orders as ten-digit numbers', () => {
    expect(docNo('PRD-60001')).toBe('7000060001');
    expect(parseDocNo('7000060001')).toBe('PRD-60001');
  });
});
