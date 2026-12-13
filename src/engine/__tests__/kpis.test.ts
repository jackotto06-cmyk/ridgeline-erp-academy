import { describe, expect, it } from 'vitest';
import { advanceWeek } from '../tick';
import { makeState } from './fixtures';
import { summarizeRun } from '../kpis';
import type { WeeklyKpis } from '../types';

describe('KPIs', () => {
  it('OTIF counts only orders shipped in full by their requested week', () => {
    // 10 sets of parts: order A (6) ships, order B (6) cannot.
    const s = makeState({
      openSalesOrders: [
        { customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 6, requestedInWeeks: 0 },
        { customerId: 'C-CAMPUS', materialId: 'BIKE-CITY', qty: 6, requestedInWeeks: 0 },
      ],
    });
    const k = advanceWeek(s).state.kpiHistory[0];
    expect(k.ordersDue).toBe(2);
    expect(k.ordersOnTimeInFull).toBe(1);
    expect(k.otif).toBe(0.5);
    expect(k.fillRate).toBe(0.5);
    expect(k.revenue).toBe(6 * 540);
  });

  it('reports null OTIF in a week with nothing due', () => {
    expect(advanceWeek(makeState()).state.kpiHistory[0].otif).toBeNull();
  });

  it('inventory turns = annualized cost of goods sold / inventory value', () => {
    const s = makeState({ openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 5, requestedInWeeks: 0 }] });
    const k = advanceWeek(s).state.kpiHistory[0];
    // 5 bikes shipped at $300 standard cost; 5 sets of parts left = $1,300.
    expect(k.inventoryValue).toBe(1300);
    expect(k.inventoryTurns).toBeCloseTo((5 * 300 * 52) / 1300, 2);
  });

  it('summarizes a run by weighting OTIF by orders, not by weeks', () => {
    const week = (w: number, due: number, ok: number): WeeklyKpis => ({
      week: w, otif: due ? ok / due : null, ordersDue: due, ordersOnTimeInFull: ok, unitsDue: due, unitsShippedOnTime: ok,
      fillRate: due ? ok / due : null, inventoryValue: 1000, inventoryTurns: 2, revenue: 0, totalCost: 100, cash: 900 - w * 100, lostOrders: 0,
    });
    const r = summarizeRun([week(1, 1, 0), week(2, 9, 9)]);
    expect(r.otif).toBeCloseTo(0.9);
    expect(r.totalCost).toBe(200);
    expect(r.lowestCash).toBe(700);
  });
});
