import { describe, expect, it } from 'vitest';
import { applyAction } from '../reducer';
import { advanceWeek, advanceWeeks } from '../tick';
import { makeState } from './fixtures';
import type { SimState } from '../types';
import type { Action } from '../actions';

const run = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

describe('requisition to purchase order', () => {
  it('needs approval before a requisition becomes a PO', () => {
    let s = makeState();
    s = run(s, { type: 'createRequisition', lines: [{ materialId: 'FRM-CITY', qty: 20 }] });
    const prId = s.docs.prs[0].id;
    const refused = applyAction(s, { type: 'createPurchaseOrder', vendorId: 'V-SUMMIT', prId, lines: [{ materialId: 'FRM-CITY', qty: 20 }] });
    expect(refused.error).toMatch(/approved/);
    expect(refused.state).toBe(s);

    s = run(s, { type: 'approveRequisition', prId });
    s = run(s, { type: 'createPurchaseOrder', vendorId: 'V-SUMMIT', prId, lines: [{ materialId: 'FRM-CITY', qty: 20 }] });
    expect(s.docs.prs[0].status).toBe('converted');
    expect(s.docs.pos[0]).toMatchObject({ vendorId: 'V-SUMMIT', dueWeek: 3, status: 'open' });
    expect(s.docs.pos[0].lines[0].unitPrice).toBe(120);
    expect(s.audit.posWithoutRequisition).toBe(0);
  });

  it('counts POs raised without a requisition as maverick buying', () => {
    const s = run(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'DRV-KIT', qty: 5 }] });
    expect(s.audit.posWithoutRequisition).toBe(1);
  });

  it('refuses materials the vendor does not sell', () => {
    const r = applyAction(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-SUMMIT', lines: [{ materialId: 'WHL-SET', qty: 5 }] });
    expect(r.error).toMatch(/does not sell/);
  });
});

describe('purchase order lifecycle', () => {
  it('moves open -> shipped -> received -> closed', () => {
    let s = run(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 10 }] });
    expect(s.docs.pos[0].status).toBe('open');
    s = advanceWeek(s).state; // Apex lead time is 1 week
    expect(s.docs.pos[0].status).toBe('shipped');
    s = run(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    expect(s.docs.pos[0].status).toBe('received');
    s = run(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    expect(s.docs.pos[0].status).toBe('closed');
  });

  it('does not let a cancelled PO arrive', () => {
    let s = run(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 10 }] });
    s = run(s, { type: 'cancelPurchaseOrder', poId: s.docs.pos[0].id });
    s = advanceWeeks(s, 3).state;
    expect(s.docs.shipments).toHaveLength(0);
  });

  it('expediting pulls arrival to next week and charges a fee', () => {
    let s = run(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-COASTAL', lines: [{ materialId: 'FRM-CITY', qty: 10 }] });
    const cash = s.finance.cash;
    s = run(s, { type: 'expeditePurchaseOrder', poId: s.docs.pos[0].id });
    expect(s.docs.pos[0].expectedWeek).toBe(2);
    expect(cash - s.finance.cash).toBeCloseTo(10 * 104 * 0.3);
    s = advanceWeek(s).state;
    expect(s.docs.shipments).toHaveLength(1);
  });

  it('delays deliveries from unreliable vendors, at most once', () => {
    let s = makeState({ vendorOverrides: { 'V-APEX': { onTimeRate: 0, qualityRate: 1, invoiceErrorRate: 0 } } });
    s = run(s, { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 10 }] });
    s = advanceWeek(s).state;
    expect(s.docs.shipments).toHaveLength(0);
    expect(s.docs.pos[0].expectedWeek).toBeGreaterThan(2);
    s = advanceWeeks(s, 2).state;
    expect(s.docs.shipments).toHaveLength(1);
  });
});
