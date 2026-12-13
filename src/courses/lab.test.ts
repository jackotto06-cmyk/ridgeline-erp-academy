import { describe, expect, it } from 'vitest';
import { advanceWeek, applyAction, type Action, type SimState } from '../engine';
import { courses, getScenario, labs, masterData } from '../content/loader';
import type { ScenarioSpec } from '../engine';
import { createLabState, evaluateLab } from './lab';
import { docNo, parseDocNo } from './docNo';

const act = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

function start(labId: string) {
  const lab = labs.get(labId)!;
  return { lab, state: createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData) };
}

/** Receive, post as billed, dispute, wait a week, pay: the clean path through an overbilled invoice. */
function receivePostDisputePay(s: SimState): SimState {
  for (const sh of s.docs.shipments.filter((x) => !x.received)) s = act(s, { type: 'postGoodsReceipt', shipmentId: sh.id });
  const inv = s.docs.invoices[0];
  s = act(s, { type: 'postInvoice', invoiceId: inv.id, amount: inv.total });
  s = act(s, { type: 'disputeInvoice', invoiceId: inv.id });
  s = advanceWeek(s).state;
  return act(s, { type: 'payInvoice', invoiceId: inv.id });
}

describe('labs', () => {
  it('match-lab starts with goods on the dock and an unposted invoice', () => {
    const { lab, state } = start('match-lab');
    expect(state.docs.shipments.filter((s) => !s.received)).toHaveLength(1);
    expect(state.docs.invoices[0].posted).toBe(false);
    expect(evaluateLab(lab, state, []).doneCount).toBe(0);
  });

  it('match-lab: the clean path completes every task with full points', () => {
    const { lab, state } = start('match-lab');
    const r = evaluateLab(lab, receivePostDisputePay(state), []);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
    expect(r.passed).toBe(true);
  });

  it('match-lab: paying the blocked invoice anyway costs points', () => {
    let { lab, state: s } = start('match-lab');
    s = act(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    s = act(s, { type: 'postInvoice', invoiceId: s.docs.invoices[0].id, amount: s.docs.invoices[0].total });
    s = act(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    const r = evaluateLab(lab, s, []);
    expect(r.done.resolve).toBe(false);
    expect(r.penalties).toHaveLength(1);
  });

  it('p2p-lab: the full clean path completes every task', () => {
    let { lab, state: s } = start('p2p-lab');
    s = act(s, { type: 'createRequisition', lines: [{ materialId: 'WHL-SET', qty: 50 }] });
    const prId = s.docs.prs[0].id;
    s = act(s, { type: 'approveRequisition', prId });
    s = act(s, { type: 'createPurchaseOrder', vendorId: 'V-COASTAL', prId, lines: [{ materialId: 'WHL-SET', qty: 50 }] });
    s = advanceWeek(s).state;
    s = receivePostDisputePay(s);
    expect(evaluateLab(lab, s, []).complete).toBe(false);
    const r = evaluateLab(lab, s, ['doc-flow']);
    expect(r.complete).toBe(true);
    expect(r.points).toBe(100);
  });

  it('p2p-lab: a PO without a requisition does not count and is penalized', () => {
    let { lab, state: s } = start('p2p-lab');
    s = act(s, { type: 'createPurchaseOrder', vendorId: 'V-COASTAL', lines: [{ materialId: 'WHL-SET', qty: 50 }] });
    const r = evaluateLab(lab, s, []);
    expect(r.done.order).toBe(false);
    expect(r.penalties[0].points).toBe(20);
  });

  it('every available course has steps and every lab is used by a course', () => {
    const used = new Set(courses.flatMap((c) => c.steps.flatMap((s) => (s.type === 'lab' ? [s.labId] : []))));
    for (const id of labs.keys()) expect(used.has(id), id).toBe(true);
  });
});

describe('document numbers', () => {
  it('formats engine ids as ten-digit numbers and parses them back', () => {
    expect(docNo('PO-4501')).toBe('4500004501');
    expect(docNo('INV-8801')).toBe('5100008801');
    expect(parseDocNo('4500004501')).toBe('PO-4501');
    expect(parseDocNo(' po-4501 ')).toBe('PO-4501');
    expect(parseDocNo('12345')).toBeNull();
  });
});
