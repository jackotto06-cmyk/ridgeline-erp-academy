import { describe, expect, it } from 'vitest';
import { advanceWeek, advanceWeeks } from '../tick';
import { buildDocFlow, buildDocFlows } from '../docFlow';
import { makeState } from './fixtures';
import { buy, receiveAll, run } from './helpers';
import type { SimState } from '../types';

const statuses = (s: SimState, poId: string) =>
  Object.fromEntries(buildDocFlow(s, poId)!.steps.map((st) => [st.kind, st.status]));

describe('document flow', () => {
  it('follows one purchase from requisition to payment', () => {
    let s = buy(makeState(), 'V-SUMMIT', 'FRM-CITY', 10);
    const poId = s.docs.pos[0].id;
    expect(statuses(s, poId)).toEqual({
      requisition: 'done', po: 'done', shipment: 'waiting', receipt: 'pending', invoice: 'pending', payment: 'pending',
    });

    s = advanceWeeks(s, 2).state; // arrives at the start of week 3
    expect(statuses(s, poId)).toMatchObject({ shipment: 'done', receipt: 'waiting', invoice: 'waiting' });

    s = advanceWeek(s).state; // a week on the dock
    expect(statuses(s, poId).receipt).toBe('blocked');

    s = receiveAll(s);
    expect(statuses(s, poId)).toMatchObject({ receipt: 'done', invoice: 'done', payment: 'waiting' });

    s = run(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    const flow = buildDocFlow(s, poId)!;
    expect(flow.steps.every((st) => st.status === 'done')).toBe(true);
    expect(flow.finished).toBe(true);
    expect(flow.summary).toBe('10 × City frame');
  });

  it('marks maverick POs as a skipped requisition', () => {
    const s = run(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'DRV-KIT', qty: 5 }] });
    const step = buildDocFlow(s, s.docs.pos[0].id)!.steps[0];
    expect(step).toMatchObject({ kind: 'requisition', status: 'skipped' });
  });

  it('does not blame the player for POs that came with the scenario', () => {
    const s = makeState({ openPurchaseOrders: [{ vendorId: 'V-SUMMIT', lines: [{ materialId: 'FRM-CITY', qty: 5 }], dueInWeeks: 1 }] });
    expect(buildDocFlow(s, s.docs.pos[0].id)!.steps[0].status).toBe('done');
  });

  it('shows a late vendor and a blocked invoice', () => {
    let s = makeState({ vendorOverrides: { 'V-COASTAL': { onTimeRate: 0, qualityRate: 1, invoiceErrorRate: 1 } } });
    s = buy(s, 'V-COASTAL', 'WHL-SET', 10);
    const poId = s.docs.pos[0].id;
    s = advanceWeeks(s, 3).state; // due week 4, the vendor slips
    const late = buildDocFlow(s, poId)!.steps.find((x) => x.kind === 'shipment')!;
    expect(late.status).toBe('late');
    expect(late.label).toMatch(/wk/);

    s = advanceWeeks(s, 2).state;
    s = receiveAll(s);
    expect(statuses(s, poId)).toMatchObject({ shipment: 'late', invoice: 'blocked' });
    s = run(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    expect(statuses(s, poId)).toMatchObject({ invoice: 'problem', payment: 'problem' });
  });

  it('shows cancelled flows and lists newest first', () => {
    let s = buy(makeState(), 'V-SUMMIT', 'FRM-CITY', 10);
    s = buy(s, 'V-APEX', 'WHL-SET', 10);
    s = run(s, { type: 'cancelPurchaseOrder', poId: s.docs.pos[0].id });
    const flows = buildDocFlows(s);
    expect(flows.map((f) => f.poId)).toEqual([s.docs.pos[1].id, s.docs.pos[0].id]);
    expect(flows[1].finished).toBe(true);
    expect(flows[1].steps[1].status).toBe('cancelled');
  });
});
