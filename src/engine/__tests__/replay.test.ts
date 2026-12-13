import { describe, expect, it } from 'vitest';
import { advanceWeek } from '../tick';
import { replayToWeek } from '../replay';
import { makeState } from './fixtures';
import { buy, receiveAll, run } from './helpers';

const demand = [{ materialId: 'BIKE-CITY', customerIds: ['C-METRO', 'C-CAMPUS'], meanPerWeek: 8, variability: 0.3, orderSize: 3 }];

function playFiveWeeks() {
  const initial = makeState({ config: { demand }, vendorOverrides: {} });
  let s = initial;
  for (let w = 0; w < 5; w++) {
    s = receiveAll(s);
    if (w % 2 === 0) s = buy(s, 'V-COASTAL', 'FRM-CITY', 12);
    if (w === 1) s = run(s, { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 15 }] });
    for (const inv of s.docs.invoices.filter((i) => !i.paid && i.matchStatus === 'matched')) {
      s = run(s, { type: 'payInvoice', invoiceId: inv.id });
    }
    s = advanceWeek(s).state;
  }
  return { initial, final: s };
}

describe('replaying a run', () => {
  it('logs every accepted action with its week', () => {
    const { final } = playFiveWeeks();
    expect(final.actionLog?.length).toBeGreaterThan(5);
    expect(final.actionLog?.[0]).toMatchObject({ week: 1, action: { type: 'createRequisition' } });
  });

  it('does not log refused actions', () => {
    const s = makeState();
    const r = run(s, { type: 'createRequisition', lines: [{ materialId: 'FRM-CITY', qty: 5 }] });
    expect(r.actionLog).toHaveLength(1);
    expect(s.actionLog).toEqual([]);
  });

  it('rebuilds the exact same company from the log', () => {
    const { initial, final } = playFiveWeeks();
    const replayed = replayToWeek(initial, final.actionLog!, final.week);
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(final));
  });

  it('stops at the start of the chosen week, before that week\'s actions', () => {
    const { initial, final } = playFiveWeeks();
    const at3 = replayToWeek(initial, final.actionLog!, 3);
    expect(at3.week).toBe(3);
    expect(at3.kpiHistory).toHaveLength(2);
    expect(at3.actionLog!.every((e) => e.week < 3)).toBe(true);
    expect(at3.docs.pos.every((p) => p.week < 3)).toBe(true);
  });
});
