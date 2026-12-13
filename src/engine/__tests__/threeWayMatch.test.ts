import { describe, expect, it } from 'vitest';
import { applyAction } from '../reducer';
import { advanceWeek } from '../tick';
import { threeWayMatch } from '../processes/procureToPay';
import { makeState } from './fixtures';
import type { SimState } from '../types';
import type { Action } from '../actions';

const run = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

const po = { lines: [{ materialId: 'WHL-SET', qty: 50, unitPrice: 80 }] };

describe('threeWayMatch (pure)', () => {
  it('passes when PO, receipt and invoice agree', () => {
    const r = threeWayMatch(po, { 'WHL-SET': 50 }, { lines: [{ materialId: 'WHL-SET', qty: 50, unitPrice: 80 }] }, 0.02);
    expect(r.status).toBe('matched');
    expect(r.payableAmount).toBe(4000);
  });

  it('allows small price differences inside tolerance', () => {
    const r = threeWayMatch(po, { 'WHL-SET': 50 }, { lines: [{ materialId: 'WHL-SET', qty: 50, unitPrice: 81 }] }, 0.02);
    expect(r.status).toBe('matched');
  });

  it('flags a price variance outside tolerance', () => {
    const r = threeWayMatch(po, { 'WHL-SET': 50 }, { lines: [{ materialId: 'WHL-SET', qty: 50, unitPrice: 86.4 }] }, 0.02);
    expect(r.status).toBe('price_variance');
    expect(r.payableAmount).toBe(4000);
  });

  it('flags billing for units that were damaged or never arrived', () => {
    const r = threeWayMatch(po, { 'WHL-SET': 46 }, { lines: [{ materialId: 'WHL-SET', qty: 50, unitPrice: 80 }] }, 0.02);
    expect(r.status).toBe('qty_variance');
    expect(r.payableAmount).toBe(46 * 80);
  });

  it('waits when no goods receipt exists', () => {
    const r = threeWayMatch(po, null, { lines: [{ materialId: 'WHL-SET', qty: 50, unitPrice: 80 }] }, 0.02);
    expect(r.status).toBe('awaiting_receipt');
  });
});

describe('invoices in the simulation', () => {
  function arrived(overrides: Parameters<typeof makeState>[0] = {}) {
    let s = makeState(overrides);
    s = run(s, { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 20 }] });
    return advanceWeek(s).state;
  }

  it('matches once the goods receipt is posted', () => {
    let s = arrived();
    expect(s.docs.invoices[0].matchStatus).toBe('awaiting_receipt');
    s = run(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    expect(s.docs.invoices[0].matchStatus).toBe('matched');
  });

  it('takes the early-payment discount on 2/10 NET30 terms', () => {
    let s = arrived();
    s = run(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    const before = s.finance.cash;
    s = run(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    expect(before - s.finance.cash).toBeCloseTo(1600 * 0.98);
    expect(s.audit.discountsTaken).toBe(1);
  });

  it('records an overpayment when an unmatched invoice is paid', () => {
    let s = arrived({ vendorOverrides: { 'V-APEX': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 1 } } });
    s = run(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    expect(s.docs.invoices[0].matchStatus).toBe('price_variance');
    s = run(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    expect(s.audit.invoicesPaidUnmatched).toBe(1);
    const over = s.finance.ledger.find((e) => e.category === 'overpayment');
    expect(over?.amount).toBeCloseTo(-(20 * 80 * 0.08));
  });

  it('a disputed invoice comes back corrected the next week', () => {
    let s = arrived({ vendorOverrides: { 'V-APEX': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 1 } } });
    s = run(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    s = run(s, { type: 'disputeInvoice', invoiceId: s.docs.invoices[0].id });
    expect(applyAction(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id }).error).toMatch(/disputed/);
    s = advanceWeek(s).state;
    expect(s.docs.invoices[0]).toMatchObject({ matchStatus: 'matched', total: 1600 });
  });

  it('refuses to dispute before goods are received', () => {
    const s = arrived({ vendorOverrides: { 'V-APEX': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 1 } } });
    expect(applyAction(s, { type: 'disputeInvoice', invoiceId: s.docs.invoices[0].id }).error).toMatch(/goods receipt/);
  });

  it('charges a late fee once an invoice passes its due week', () => {
    let s = arrived();
    s = run(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id });
    for (let i = 0; i < 5; i++) s = advanceWeek(s).state;
    const fees = s.finance.ledger.filter((e) => e.category === 'late_fee');
    expect(fees).toHaveLength(1);
  });
});
