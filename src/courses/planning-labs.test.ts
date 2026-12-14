// Phase 3 content: the planning and master data labs can be finished through the
// engine, and the planning activities produce the numbers their text quotes.

import { describe, expect, it } from 'vitest';
import { advanceWeeks, applyAction, createInitialState, type Action, type ScenarioSpec, type SimState } from '../engine';
import { activities, getScenario, labs, masterData } from '../content/loader';
import { scoreRun } from '../content/scoring';
import type { RunTheBusinessActivity, ScenarioDecisionActivity } from '../content/schema';
import { simulateDecision } from '../ui/sim/simulate';
import { createLabState, evaluateLab } from './lab';

const act = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

function start(labId: string) {
  const lab = labs.get(labId)!;
  return { lab, state: createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData) };
}

describe('MRP lab', () => {
  it('starts with nothing done', () => {
    const { lab, state } = start('mrp-lab');
    expect(evaluateLab(lab, state, []).doneCount).toBe(0);
  });

  it('the clean path plans, converts and orders in time', () => {
    let { lab, state: s } = start('mrp-lab');
    s = act(s, { type: 'runMrp' });
    const open = (m: string) => s.docs.plannedOrders.filter((p) => p.materialId === m && p.status === 'open');
    expect(open('FRM-CITY').map((p) => [p.week, p.qty])).toEqual([[7, 6], [8, 10]]);
    expect(open('DRV-KIT').map((p) => [p.week, p.qty])).toEqual([[7, 18], [8, 10]]);
    expect(open('WHL-SET')).toHaveLength(0);
    expect(open('DRV-KIT')[0].exception).toMatch(/past/);
    for (const [m, vendorId] of [['FRM-CITY', 'V-SUMMIT'], ['DRV-KIT', 'V-APEX']] as const) {
      s = act(s, { type: 'convertPlannedOrder', plannedOrderId: open(m)[0].id });
      const pr = s.docs.prs.at(-1)!;
      s = act(s, { type: 'approveRequisition', prId: pr.id });
      s = act(s, { type: 'createPurchaseOrder', vendorId, prId: pr.id, lines: pr.lines.map((l) => ({ materialId: l.materialId, qty: l.qty })) });
      expect(s.docs.pos.at(-1)!.expectedWeek).toBeLessThanOrEqual(7);
    }
    const r = evaluateLab(lab, s, ['bom', 'mrp-list']);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
  });
});

describe('master data lab', () => {
  it('the light set cannot be ordered until its purchasing view is added', () => {
    let { lab, state: s } = start('md-lab');
    const po: Action = { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'LGT-SET', qty: 20 }] };
    expect(applyAction(s, po).error).toMatch(/purchasing view is missing/);
    s = act(s, { type: 'changeMaterial', materialId: 'LGT-SET', views: { purchasing: true } });
    s = act(s, po);
    s = act(s, { type: 'createMaterial', id: 'BELL', name: 'Bell', materialType: 'raw', views: { purchasing: true, mrp: true, accounting: true }, standardCost: 4, mrpType: 'VB', reorderPoint: 30 });
    s = act(s, { type: 'createVendor', name: 'Ringwell Bells', leadTimeWeeks: 2, paymentTerms: 'NET30', prices: { BELL: 4 } });
    s = act(s, { type: 'createPurchaseOrder', vendorId: s.master.vendors.at(-1)!.id, lines: [{ materialId: 'BELL', qty: 50 }] });
    const r = evaluateLab(lab, s, []);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
    // The goods receipt for the light sets posts, now the record is complete.
    s = advanceWeeks(s, 1).state;
    const shp = s.docs.shipments.find((x) => x.lines[0].materialId === 'LGT-SET')!;
    expect(applyAction(s, { type: 'postGoodsReceipt', shipmentId: shp.id }).error).toBeUndefined();
  });
});

describe('order size decision', () => {
  const a = activities.get('plan-order-size') as ScenarioDecisionActivity;
  const out = Object.fromEntries(a.options.map((o) => [o.id, simulateDecision(a.scenarioId, o.actions, a.simulateWeeks)]));
  const wheelPos = (id: string) => out[id].state.docs.pos.filter((p) => p.lines[0].materialId === 'WHL-SET').length;

  it('quotes the simulated costs', () => {
    expect(out['lot-10'].stockingCost).toBe(1297);
    expect(out['lot-50'].stockingCost).toBe(973);
    expect(out['lot-150'].stockingCost).toBe(1183);
    expect([wheelPos('lot-10'), wheelPos('lot-50'), wheelPos('lot-150')]).toEqual([10, 2, 1]);
    expect(out['lot-150'].state.inventory['WHL-SET'].onHand).toBe(70);
    for (const o of Object.values(out)) expect(o.summary.otif).toBe(1);
  });

  it('the best-scored option is the cheapest', () => {
    const best = [...a.options].sort((x, y) => y.points - x.points)[0];
    const cheapest = Object.entries(out).sort((x, y) => x[1].stockingCost - y[1].stockingCost)[0][0];
    expect(best.id).toBe(cheapest);
  });
});

describe('safety stock round', () => {
  const a = activities.get('plan-safety-stock-round') as RunTheBusinessActivity;
  const play = (actions: Action[]) => {
    let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
    for (const x of actions) s = act(s, x);
    return scoreRun(a, advanceWeeks(s, a.weeks).state).points;
  };
  const set = (m: string, reorderPoint: number, fixedLotSize: number): Action => ({ type: 'setPlanningParams', materialId: m, mrpType: 'VB', reorderPoint, lotSizing: 'FX', fixedLotSize });

  it('fails with the old reorder points', () => {
    expect(play([])).toBeLessThan(a.scoring.passAt);
  });
  it('fails with no safety stock in the reorder point', () => {
    expect(play([set('FRM-CITY', 20, 20), set('WHL-SET', 10, 20), set('DRV-KIT', 10, 20)])).toBeLessThan(a.scoring.passAt);
  });
  it('passes in full with lead-time use plus a buffer', () => {
    expect(play([set('FRM-CITY', 28, 20), set('WHL-SET', 18, 20), set('DRV-KIT', 18, 20)])).toBe(100);
  });
  it('loses points for ordering 10 at a time, or for hoarding', () => {
    expect(play([set('FRM-CITY', 30, 10), set('WHL-SET', 20, 10), set('DRV-KIT', 20, 10)])).toBeLessThan(100);
    expect(play([set('FRM-CITY', 60, 60), set('WHL-SET', 60, 60), set('DRV-KIT', 60, 60)])).toBeLessThan(100);
  });
});
