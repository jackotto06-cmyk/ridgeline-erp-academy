import { describe, expect, it } from 'vitest';
import { advanceWeek, advanceWeeks } from '../tick';
import { explainRun } from '../debrief';
import { makeState } from './fixtures';
import { buy, receiveAll, run } from './helpers';
import type { ScenarioSpec } from '../state';
import type { SimState } from '../types';

/** No frames on hand and 5 bikes due in week 3: the frames must arrive by then. */
const frameGap = (over: Partial<ScenarioSpec> = {}) =>
  makeState({
    inventory: { 'FRM-CITY': 0, 'WHL-SET': 20, 'DRV-KIT': 20, 'BIKE-CITY': 0 },
    openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 5, requestedInWeeks: 2 }],
    ...over,
  });

const weeks = (s: SimState, n: number, each: (s: SimState) => SimState = (x) => x) => {
  for (let i = 0; i < n; i++) s = advanceWeek(each(s)).state;
  return s;
};

describe('debrief: late customer orders', () => {
  it('blames the unreliable vendor the player chose', () => {
    let s = frameGap({ vendorOverrides: { 'V-SUMMIT': { onTimeRate: 0 } } });
    s = buy(s, 'V-SUMMIT', 'FRM-CITY', 10); // due week 3, will slip
    s = weeks(s, 3, receiveAll);
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('otif'));
    expect(chain.fix).toBe('reliable-vendor');
    expect(chain.retryWeek).toBe(1);
    expect(chain.poId).toBe(s.docs.pos[0].id);
    expect(chain.links.map((l) => l.role)).toEqual(['outcome', 'cause', 'cause', 'decision']);
    expect(chain.links[1].text).toMatch(/ran out of city frames/);
    expect(chain.links[2].text).toMatch(/promised for week 3/);
    expect(chain.links[3].text).toMatch(/Summit Frameworks/);
  });

  it('blames a delivery left on the dock', () => {
    let s = buy(frameGap(), 'V-SUMMIT', 'FRM-CITY', 10);
    s = weeks(s, 3); // never posts a goods receipt
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('otif'));
    expect(chain.fix).toBe('post-receipts');
    expect(chain.retryWeek).toBe(3);
    expect(chain.focus).toEqual(['shipment', 'receipt']);
    expect(chain.links.at(-1)!.text).toMatch(/No goods receipt/);
  });

  it('blames ordering too late for the lead time', () => {
    let s = advanceWeek(frameGap()).state; // waits a week
    s = buy(s, 'V-SUMMIT', 'FRM-CITY', 10); // week 2 + 2 weeks = week 4
    s = weeks(s, 2, receiveAll);
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('otif'));
    expect(chain.fix).toBe('order-earlier');
    expect(chain.retryWeek).toBe(1);
    expect(chain.links.at(-1)!.text).toMatch(/ordered by week 1/);
  });

  it('reacts-to-late for a scenario PO the player did not place', () => {
    let s = frameGap({
      openPurchaseOrders: [{ vendorId: 'V-COASTAL', lines: [{ materialId: 'FRM-CITY', qty: 10 }], dueInWeeks: 1, arrivesInWeeks: 3, lockedArrival: true }],
    });
    s = weeks(s, 3, receiveAll);
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('otif'));
    expect(chain.fix).toBe('react-to-late');
    expect(chain.retryWeek).toBe(2);
  });

  it('groups orders with the same cause and flags lost ones', () => {
    let s = frameGap({
      openSalesOrders: [
        { customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 5, requestedInWeeks: 0 },
        { customerId: 'C-CAMPUS', materialId: 'BIKE-CITY', qty: 3, requestedInWeeks: 1 },
      ],
    });
    s = weeks(s, 4);
    const chains = explainRun(s).filter((c) => c.kpis.includes('otif'));
    expect(chains).toHaveLength(1);
    expect(chains[0].count).toBe(2);
    expect(chains[0].kpis).toContain('lostOrders');
    expect(chains[0].links[0].text).toMatch(/1 more order/);
  });

  it('finds nothing to explain in a clean run', () => {
    let s = makeState({ openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 5, requestedInWeeks: 1 }] });
    s = weeks(s, 3);
    expect(explainRun(s)).toEqual([]);
  });
});

describe('debrief: paying vendors', () => {
  it('explains an invoice paid despite a price variance', () => {
    let s = makeState({ vendorOverrides: { 'V-APEX': { invoiceErrorRate: 1 } } });
    s = buy(s, 'V-APEX', 'WHL-SET', 10);
    s = receiveAll(advanceWeek(s).state);
    s = run(s, { type: 'payInvoice', invoiceId: s.docs.invoices[0].id });
    s = advanceWeek(s).state;
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('invoicesPaidUnmatched'));
    expect(chain.fix).toBe('dispute-invoices');
    expect(chain.links[0].text).toMatch(/\$64 more/);
    expect(chain.links[1].text).toMatch(/billed at \$86.40/);
    expect(chain.retryWeek).toBe(2);
  });

  it('explains a late fee on a matched invoice', () => {
    let s = buy(makeState(), 'V-COASTAL', 'WHL-SET', 10); // arrives week 4, NET15 = due week 6
    s = weeks(s, 6, receiveAll);
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('invoicesPastDue'));
    expect(chain.fix).toBe('pay-on-time');
    expect(chain.retryWeek).toBe(6);
  });

  it('traces a late fee back to a missing goods receipt', () => {
    let s = buy(makeState(), 'V-COASTAL', 'WHL-SET', 10);
    s = weeks(s, 6);
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('invoicesPastDue'));
    expect(chain.fix).toBe('post-receipts');
    expect(chain.retryWeek).toBe(4);
  });
});

describe('debrief: purchasing habits', () => {
  it('flags oversized orders when inventory piles up', () => {
    let s = makeState({
      config: {
        demand: [{ materialId: 'BIKE-CITY', customerIds: ['C-METRO'], meanPerWeek: 10, variability: 0, orderSize: 5 }],
        weeklyOverhead: 0,
        holdingRatePerWeek: 0,
      },
    });
    s = buy(s, 'V-APEX', 'WHL-SET', 60);
    s = weeks(s, 3, receiveAll);
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('avgInventoryValue'));
    expect(chain.fix).toBe('smaller-orders');
    expect(chain.links[1].text).toMatch(/60 wheel sets.*6\.0 weeks/);
  });

  it('collects POs raised without a requisition', () => {
    let s = run(makeState(), { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'DRV-KIT', qty: 5 }] });
    s = advanceWeek(s).state;
    s = run(s, { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 5 }] });
    s = advanceWeeks(s, 1).state;
    const [chain] = explainRun(s).filter((c) => c.kpis.includes('posWithoutRequisition'));
    expect(chain.count).toBe(2);
    expect(chain.retryWeek).toBe(1);
    expect(chain.focus).toContain('requisition');
  });
});
