import { describe, expect, it } from 'vitest';
import { applyAction } from '../reducer';
import { advanceWeek } from '../tick';
import { buildDocFlow } from '../docFlow';
import { makeState } from './fixtures';
import { buy, receiveAll, run } from './helpers';

/** Coastal always overbills by 8% here, and accounts payable enters invoices by hand. */
function labState(invoiceErrorRate = 1) {
  return makeState({
    config: { demand: [], weeklyOverhead: 0, holdingRatePerWeek: 0, finishedGoodsTarget: 0, manualInvoiceEntry: true },
    vendorOverrides: { 'V-COASTAL': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate, leadTimeWeeks: 1 } },
  });
}

function delivered(invoiceErrorRate = 1) {
  let s = buy(labState(invoiceErrorRate), 'V-COASTAL', 'WHL-SET', 50);
  s = advanceWeek(s).state;
  return s;
}

describe('manual invoice entry', () => {
  it('leaves vendor invoices unposted until accounts payable enters them', () => {
    const s = delivered();
    const inv = s.docs.invoices[0];
    expect(inv.posted).toBe(false);
    expect(inv.total).toBe(3780);
    expect(buildDocFlow(s, inv.poId)!.steps.find((x) => x.kind === 'invoice')!.label).toBe('Not posted');
  });

  it('keeps invoices posted by default, so existing activities are unchanged', () => {
    let s = buy(makeState(), 'V-COASTAL', 'WHL-SET', 50);
    s = advanceWeek(advanceWeek(advanceWeek(s).state).state).state;
    expect(s.docs.invoices[0].posted).toBeUndefined();
  });

  it('refuses an amount that does not match the paper invoice', () => {
    const s = receiveAll(delivered());
    const r = applyAction(s, { type: 'postInvoice', invoiceId: s.docs.invoices[0].id, amount: 3500 });
    expect(r.error).toMatch(/280\.00 less/);
  });

  it('posts and blocks an overbilled invoice for a price variance', () => {
    let s = receiveAll(delivered());
    const id = s.docs.invoices[0].id;
    s = run(s, { type: 'postInvoice', invoiceId: id, amount: 3780 });
    expect(s.docs.invoices[0].posted).toBe(true);
    expect(s.docs.invoices[0].matchStatus).toBe('price_variance');
    expect(applyAction(s, { type: 'postInvoice', invoiceId: id, amount: 3780 }).error).toMatch(/already posted/);
  });

  it('posts a clean invoice as matched', () => {
    let s = receiveAll(delivered(0));
    s = run(s, { type: 'postInvoice', invoiceId: s.docs.invoices[0].id, amount: 3500 });
    expect(s.docs.invoices[0].matchStatus).toBe('matched');
  });

  it('will not pay or dispute an invoice that has not been posted', () => {
    const s = receiveAll(delivered());
    const id = s.docs.invoices[0].id;
    expect(applyAction(s, { type: 'payInvoice', invoiceId: id }).error).toMatch(/not been posted/);
    expect(applyAction(s, { type: 'disputeInvoice', invoiceId: id }).error).toMatch(/not been posted/);
  });

  it('runs the full lab path: post, dispute, corrected invoice, clean payment', () => {
    let s = receiveAll(delivered());
    const id = s.docs.invoices[0].id;
    s = run(s, { type: 'postInvoice', invoiceId: id, amount: 3780 });
    s = run(s, { type: 'disputeInvoice', invoiceId: id });
    s = advanceWeek(s).state;
    expect(s.docs.invoices[0].matchStatus).toBe('matched');
    expect(s.docs.invoices[0].total).toBe(3500);
    s = run(s, { type: 'payInvoice', invoiceId: id });
    expect(s.audit.invoicesPaidUnmatched).toBe(0);
    expect(s.docs.pos[0].status).toBe('closed');
  });
});
