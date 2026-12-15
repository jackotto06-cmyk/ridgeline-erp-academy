import { describe, expect, it } from 'vitest';
import { advanceWeek, advanceWeeks } from '../tick';
import { makeState } from './fixtures';
import { buy, receiveAll, run } from './helpers';

/** Summit's record says 1 week, but it really takes 3. */
const stale = () =>
  makeState({
    vendorOverrides: { 'V-SUMMIT': { leadTimeWeeks: 1, actualLeadTimeWeeks: 3, onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 0 } },
  });

describe('a supplier record with a stale lead time', () => {
  it('promises the PO on the record but delivers on the real lead time', () => {
    let s = buy(stale(), 'V-SUMMIT', 'FRM-CITY', 20);
    const po = s.docs.pos.at(-1)!;
    expect([po.week, po.dueWeek]).toEqual([1, 2]);

    const due = advanceWeek(s);
    s = due.state;
    expect(s.docs.shipments).toHaveLength(0);
    expect(s.docs.pos.at(-1)!.expectedWeek).toBe(4);
    expect(due.events.some((e) => e.kind === 'bad' && /take 3 weeks, but the supplier record says 1/.test(e.text))).toBe(true);

    s = advanceWeeks(s, 2).state;
    expect(s.docs.shipments.map((x) => x.week)).toEqual([4]);
    s = receiveAll(s);
    expect(s.inventory['FRM-CITY'].onHand).toBe(30);
  });

  it('is on time once the record holds the real lead time', () => {
    let s = run(stale(), { type: 'changeVendor', vendorId: 'V-SUMMIT', leadTimeWeeks: 3 });
    s = buy(s, 'V-SUMMIT', 'FRM-CITY', 20);
    expect(s.docs.pos.at(-1)!.dueWeek).toBe(4);
    const r = advanceWeeks(s, 3);
    expect(r.state.docs.shipments.map((x) => x.week)).toEqual([4]);
    expect(r.events.some((e) => /supplier record says/.test(e.text))).toBe(false);
  });

  it('an expedited order is not held back by the real lead time', () => {
    let s = buy(stale(), 'V-SUMMIT', 'FRM-CITY', 20);
    s = run(advanceWeek(s).state, { type: 'expeditePurchaseOrder', poId: s.docs.pos.at(-1)!.id });
    s = advanceWeek(s).state;
    expect(s.docs.shipments.map((x) => x.week)).toEqual([3]);
  });

  it('changes nothing for suppliers without a real lead time', () => {
    let s = buy(makeState(), 'V-SUMMIT', 'FRM-CITY', 20);
    s = advanceWeeks(s, 2).state;
    expect(s.docs.shipments.map((x) => x.week)).toEqual([3]);
  });
});
