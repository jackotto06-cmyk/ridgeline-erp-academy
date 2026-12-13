import { describe, expect, it } from 'vitest';
import { advanceWeek, advanceWeeks } from '../tick';
import { makeState } from './fixtures';
import { summarizeRun } from '../kpis';

const demand = [{ materialId: 'BIKE-CITY', customerIds: ['C-METRO', 'C-CAMPUS'], meanPerWeek: 8, variability: 0.3, orderSize: 3 }];

describe('weekly time step', () => {
  it('advances the week and records KPIs for the week that closed', () => {
    const { state } = advanceWeek(makeState());
    expect(state.week).toBe(2);
    expect(state.kpiHistory).toHaveLength(1);
    expect(state.kpiHistory[0].week).toBe(1);
  });

  it('creates customer orders from demand, due after the customer lead time', () => {
    const { state } = advanceWeek(makeState({ config: { demand, weeklyOverhead: 0, holdingRatePerWeek: 0 } }));
    const orders = state.docs.salesOrders;
    expect(orders.length).toBeGreaterThan(0);
    for (const o of orders) expect(o.requestedWeek).toBe(3);
    const units = orders.reduce((s, o) => s + o.lines[0].qty, 0);
    expect(units).toBeGreaterThanOrEqual(Math.round(8 * 0.7));
    expect(units).toBeLessThanOrEqual(Math.round(8 * 1.3));
  });

  it('is reproducible: same seed and choices give the same result', () => {
    const cfg = { config: { demand }, vendorOverrides: {} };
    const a = advanceWeeks(makeState(cfg), 6).state;
    const b = advanceWeeks(makeState(cfg), 6).state;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('demand does not depend on supply-side randomness', () => {
    const a = advanceWeeks(makeState({ config: { demand } }), 4).state;
    const b = advanceWeeks(makeState({ config: { demand }, vendorOverrides: {} }), 4).state;
    expect(a.docs.salesOrders.map((o) => o.lines[0].qty)).toEqual(b.docs.salesOrders.map((o) => o.lines[0].qty));
  });

  it('charges holding cost and overhead each week', () => {
    const s = makeState({ config: { demand: [], weeklyOverhead: 1000, holdingRatePerWeek: 0.01, finishedGoodsTarget: 0 } });
    const { state } = advanceWeek(s);
    expect(s.finance.cash - state.finance.cash).toBeCloseTo(1000 + 2600 * 0.01);
    expect(state.kpiHistory[0].totalCost).toBeCloseTo(1026);
  });

  it('cancels orders that wait too long and counts them as lost', () => {
    const s = makeState({
      inventory: {},
      openSalesOrders: [{ customerId: 'C-NORTH', materialId: 'BIKE-CITY', qty: 5, requestedInWeeks: 0 }],
    });
    const { state } = advanceWeeks(s, 3);
    expect(state.docs.salesOrders[0].status).toBe('cancelled');
    expect(summarizeRun(state.kpiHistory).lostOrders).toBe(1);
  });
});
