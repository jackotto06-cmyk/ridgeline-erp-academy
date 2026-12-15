// Module 1 (master data): the record audit, the stale lead time decision and the
// lead time lab produce what their text says.

import { describe, expect, it } from 'vitest';
import { activities, getScenario, labs, masterData, modules } from './loader';
import { advanceWeeks, applyAction, createInitialState, summarizeRun, type Action, type ScenarioSpec, type SimState } from '../engine';
import { scoreAudit } from './scoring';
import { createLabState, evaluateLab } from '../courses/lab';

const act = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

describe('Module 1', () => {
  it('is released with lessons and activities', () => {
    const m = modules.find((x) => x.id === 'master-data')!;
    expect(m.status).toBe('available');
    expect(m.sequence.filter((i) => i.kind === 'activity')).toHaveLength(3);
  });

  it('the record audit scores by the share judged right, and every verdict is used', () => {
    const a = activities.get('md-find-bad-records');
    if (a?.type !== 'record-audit') throw new Error('missing');
    const perfect = Object.fromEntries(a.cases.map((c) => [c.id, c.answer]));
    expect(scoreAudit(a, perfect)).toBe(100);
    expect(scoreAudit(a, {})).toBe(0);
    const allFine = Object.fromEntries(a.cases.map((c) => [c.id, 'ok']));
    expect(scoreAudit(a, allFine)).toBeLessThan(a.scoring.passAt);
    expect(new Set(a.cases.map((c) => c.answer))).toEqual(new Set(a.reasons.map((r) => r.id)));
  });

  it('the stale lead time outcomes match what the feedback text claims', () => {
    const a = activities.get('md-stale-lead-time');
    if (a?.type !== 'scenario-decision') throw new Error('missing');
    const outcome = (id: string) => {
      let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
      for (const x of a.options.find((o) => o.id === id)!.actions) s = act(s, x);
      const end = advanceWeeks(s, a.simulateWeeks).state;
      const h = end.kpiHistory;
      return {
        due: h.reduce((t, k) => t + k.ordersDue, 0),
        otif: h.reduce((t, k) => t + k.ordersOnTimeInFull, 0),
        avgInv: summarizeRun(h).avgInventoryValue,
        frames: end.inventory['FRM-CITY'].onHand,
      };
    };
    const leave = outcome('leave');
    expect([leave.otif, leave.due]).toEqual([7, 13]);
    expect(outcome('lead-only').otif).toBe(7);
    const rop = outcome('rop-only');
    const both = outcome('fix-both');
    expect(rop.otif).toBe(rop.due);
    expect(both.otif).toBe(both.due);
    expect(Math.round(rop.avgInv)).toBe(9633);
    expect(Math.round(both.avgInv)).toBe(7533);
    expect(rop.frames).toBe(40);
  });
});

describe('lead time lab', () => {
  const start = () => {
    const lab = labs.get('lead-time-lab')!;
    return { lab, state: createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData) };
  };

  it('opens in week 10 with late frame orders and nothing done', () => {
    const { lab, state } = start();
    expect(state.week).toBe(10);
    const frames = state.docs.pos.filter((p) => p.lines[0].materialId === 'FRM-CITY' && p.status !== 'open');
    expect(frames.length).toBeGreaterThan(0);
    for (const po of frames) expect(po.expectedWeek - po.week).toBe(3);
    expect(evaluateLab(lab, state, []).doneCount).toBe(0);
  });

  it('the clean path finishes every task', () => {
    let { lab, state: s } = start();
    s = act(s, { type: 'changeVendor', vendorId: 'V-SUMMIT', leadTimeWeeks: 3 });
    s = act(s, { type: 'setPlanningParams', materialId: 'FRM-CITY', reorderPoint: 35 });
    const r = evaluateLab(lab, s, ['po-list']);
    expect(r.doneCount).toBe(lab.tasks.length);
  });

  it('a wrong lead time does not count', () => {
    let { lab, state: s } = start();
    s = act(s, { type: 'changeVendor', vendorId: 'V-SUMMIT', leadTimeWeeks: 6 });
    expect(evaluateLab(lab, s, []).done.lead).toBe(false);
  });
});
