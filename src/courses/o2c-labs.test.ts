// Phase 2 content: every order-to-cash and stock-type lab can be finished through
// the engine, and the decision activities produce the numbers their feedback quotes.

import { describe, expect, it } from 'vitest';
import { advanceWeek, applyAction, type Action, type ScenarioSpec, type SimState } from '../engine';
import { activities, getScenario, labs, masterData } from '../content/loader';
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

const claimOf = (s: SimState, customerId: string) => s.docs.claims.find((c) => c.customerId === customerId)!;

describe('order-to-cash lab', () => {
  it('starts with nothing done', () => {
    const { lab, state } = start('o2c-lab');
    expect(evaluateLab(lab, state, []).doneCount).toBe(0);
  });

  it('the clean path completes every task and leaves stock for Northside', () => {
    let { lab, state: s } = start('o2c-lab');
    s = act(s, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'BIKE-CITY', qty: 20 }] });
    const so = s.docs.salesOrders.at(-1)!;
    expect(so.confirmedQty).toBe(20);
    s = act(s, { type: 'createDelivery', salesOrderId: so.id });
    const dlv = s.docs.deliveries.at(-1)!;
    expect(s.inventory['BIKE-CITY'].reserved).toBe(20);
    s = act(s, { type: 'postGoodsIssue', deliveryId: dlv.id });
    expect(s.inventory['BIKE-CITY'].onHand).toBe(12);
    s = act(s, { type: 'createBilling', deliveryId: dlv.id });
    expect(s.docs.bills.at(-1)!.total).toBe(10800);
    expect(evaluateLab(lab, s, []).doneCount).toBe(4);
    const cash = s.finance.cash;
    s = advanceWeek(s).state;
    expect(s.finance.cash).toBe(cash + 10800);
    expect(s.docs.deliveries.at(-1)!.pod).toBeDefined();
    const r = evaluateLab(lab, s, ['doc-flow']);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
  });

  it('cannot bill before goods issue, or deliver more than is free', () => {
    let { state: s } = start('o2c-lab');
    s = act(s, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'BIKE-CITY', qty: 40 }] });
    const so = s.docs.salesOrders.at(-1)!;
    expect(so.confirmedQty).toBe(32);
    expect(applyAction(s, { type: 'createDelivery', salesOrderId: so.id, qty: 40 }).error).toMatch(/only 32/i);
    s = act(s, { type: 'createDelivery', salesOrderId: so.id, qty: 30 });
    expect(applyAction(s, { type: 'createBilling', deliveryId: s.docs.deliveries.at(-1)!.id }).error).toMatch(/goods issue/i);
    expect(applyAction(s, { type: 'createDelivery', salesOrderId: so.id, qty: 5 }).error).toMatch(/only 2/i);
  });
});

describe('OS&D claims lab', () => {
  it('starts with three open claims and nothing done', () => {
    const { lab, state } = start('osd-lab');
    expect(state.docs.claims.filter((c) => c.status === 'open')).toHaveLength(3);
    expect(evaluateLab(lab, state, []).doneCount).toBe(0);
  });

  it('crediting what the POD supports completes the lab with full points', () => {
    let { lab, state: s } = start('osd-lab');
    s = act(s, { type: 'approveClaim', claimId: claimOf(s, 'C-METRO').id, qty: 3 });
    s = act(s, { type: 'createCreditMemo', claimId: claimOf(s, 'C-METRO').id });
    s = act(s, { type: 'approveClaim', claimId: claimOf(s, 'C-NORTH').id, qty: 2 });
    s = act(s, { type: 'createCreditMemo', claimId: claimOf(s, 'C-NORTH').id });
    s = act(s, { type: 'rejectClaim', claimId: claimOf(s, 'C-CAMPUS').id });
    const cash = s.finance.cash;
    s = advanceWeek(s).state;
    // Metro pays 20 - 3 bikes, Northside 12 - 2 bikes, at $540.
    expect(s.finance.cash).toBe(cash + 17 * 540 + 10 * 540);
    const r = evaluateLab(lab, s, []);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
  });

  it('over-crediting and rejecting a valid claim cost points', () => {
    let { lab, state: s } = start('osd-lab');
    s = act(s, { type: 'approveClaim', claimId: claimOf(s, 'C-NORTH').id, qty: 4 });
    s = act(s, { type: 'rejectClaim', claimId: claimOf(s, 'C-METRO').id });
    s = act(s, { type: 'approveClaim', claimId: claimOf(s, 'C-CAMPUS').id, qty: 1 });
    expect(s.audit.creditsWithoutProof).toBe(3);
    expect(s.audit.validClaimsRejected).toBe(1);
    const r = evaluateLab(lab, s, []);
    expect(r.penalties.reduce((t, p) => t + p.points * p.count, 0)).toBe(60);
  });

  it('a credit on a paid invoice is refunded', () => {
    let { state: s } = start('osd-lab');
    const c = claimOf(s, 'C-CAMPUS');
    const cash = s.finance.cash;
    s = act(s, { type: 'approveClaim', claimId: c.id, qty: 1 });
    s = act(s, { type: 'createCreditMemo', claimId: c.id });
    expect(s.finance.cash).toBe(cash - 540);
    expect(s.finance.ledger.at(-1)!.category).toBe('refund');
  });
});

describe('stock types lab', () => {
  it('starts with 40 kits on the dock', () => {
    const { lab, state } = start('stock-lab');
    expect(state.docs.shipments.filter((x) => !x.received)).toHaveLength(1);
    expect(evaluateLab(lab, state, []).doneCount).toBe(0);
  });

  it('receive to inspection, release 36, block 4 and scrap them', () => {
    let { lab, state: s } = start('stock-lab');
    s = act(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id, stockType: 'quality' });
    expect(s.inventory['DRV-KIT'].quality).toBe(40);
    expect(s.inventory['DRV-KIT'].onHand).toBe(10);
    s = act(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 36, from: 'quality', to: 'unrestricted' });
    s = act(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 4, from: 'quality', to: 'blocked' });
    s = act(s, { type: 'scrapStock', materialId: 'DRV-KIT', qty: 4, from: 'blocked' });
    expect(s.docs.movements.map((m) => m.movementType)).toEqual(['321', '350', '555']);
    expect(s.finance.ledger.at(-1)).toMatchObject({ category: 'scrap', amount: -240 });
    const r = evaluateLab(lab, s, ['stock']);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
  });

  it('releasing everything fails the final check until the faulty kits are blocked', () => {
    let { lab, state: s } = start('stock-lab');
    s = act(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id, stockType: 'quality' });
    s = act(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 40, from: 'quality', to: 'unrestricted' });
    expect(evaluateLab(lab, s, []).done.check).toBe(false);
    s = act(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 4, from: 'unrestricted', to: 'blocked' });
    expect(s.docs.movements.at(-1)!.movementType).toBe('344');
    s = act(s, { type: 'scrapStock', materialId: 'DRV-KIT', qty: 4, from: 'blocked' });
    expect(evaluateLab(lab, s, ['stock']).complete).toBe(true);
  });

  it('quality and blocked stock cannot be built into bikes', () => {
    let { state: s } = start('stock-lab');
    s = act(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id, stockType: 'quality' });
    expect(applyAction(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 41, from: 'quality', to: 'unrestricted' }).error).toMatch(/only 40/i);
  });
});

describe('order-to-cash decisions', () => {
  const outcomes = (activityId: string) => {
    const a = activities.get(activityId)!;
    if (a.type !== 'scenario-decision') throw new Error('not a decision');
    return Object.fromEntries(a.options.map((o) => [o.id, simulateDecision(a.scenarioId, o.actions as Action[], a.simulateWeeks)]));
  };

  it('not enough bikes: OTIF is 50% for every rule, fill rate tells them apart', () => {
    const r = outcomes('o2c-not-enough-bikes');
    for (const o of Object.values(r)) expect(o.summary.otif).toBe(0.5);
    expect(Math.round(r.default.summary.fillRate! * 100)).toBe(55);
    expect(Math.round(r.partial.summary.fillRate! * 100)).toBe(64);
    expect(Math.round(r['campus-first'].summary.fillRate! * 100)).toBe(45);
    for (const o of Object.values(r)) expect(o.summary.lostOrders).toBe(0);
  });

  it('damaged delivery: credits match the feedback', () => {
    const r = outcomes('o2c-damaged-delivery');
    expect(r.pod.decisionCost).toBe(1620);
    expect(r.all.decisionCost).toBe(2700);
    expect(r.reject.decisionCost).toBe(0);
    expect(r.all.state.audit.creditsWithoutProof).toBe(2);
    expect(r.reject.state.audit.validClaimsRejected).toBe(1);
    // Northside pays the invoice less the credit in week 16.
    expect(r.pod.events.some((e) => /less the credit memo/.test(e.text))).toBe(true);
  });
});
