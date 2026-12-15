import { describe, expect, it } from 'vitest';
import { applyAction } from '../reducer';
import { advanceWeek, advanceWeeks } from '../tick';
import { capacityPlan, expectedGood, qtyForYield, scrapFor } from '../processes/production';
import { stockRequirements } from '../processes/planning';
import { explainRun } from '../debrief';
import { summarizeRun } from '../kpis';
import { makeState } from './fixtures';
import { run } from './helpers';
import type { ScenarioSpec } from '../state';

/** A shop on production orders, with plenty of parts and no customers unless a test adds them. */
const shop = (overrides: Partial<ScenarioSpec> = {}) =>
  makeState({
    inventory: { 'FRM-CITY': 100, 'WHL-SET': 100, 'DRV-KIT': 100, 'BIKE-CITY': 0 },
    config: {
      demand: [],
      weeklyOverhead: 0,
      holdingRatePerWeek: 0,
      finishedGoodsTarget: 0,
      productionOrders: true,
      assemblyCapacity: 30,
      overtimeCapacity: 10,
      overtimeCostPerUnit: 40,
      ...(overrides.config ?? {}),
    },
    ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== 'config')),
  });

const bikes = (s: ReturnType<typeof shop>) => s.inventory['BIKE-CITY'].onHand;

describe('production orders', () => {
  it('builds nothing without a released order', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10 });
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(0);
    expect(s.docs.productionOrders[0].status).toBe('created');
    expect(s.inventory['FRM-CITY'].onHand).toBe(100);
  });

  it('builds a released order and backflushes the components', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 12, release: true });
    const po = s.docs.productionOrders[0];
    expect(po.status).toBe('released');
    // Releasing does not touch stock: parts leave when units are confirmed.
    expect(s.inventory['WHL-SET'].onHand).toBe(100);
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(12);
    expect(s.inventory['WHL-SET'].onHand).toBe(88);
    expect(s.docs.productionOrders[0]).toMatchObject({ status: 'completed', qtyGood: 12, qtyScrap: 0, completedWeek: 1 });
  });

  it('caps each week at capacity and carries the rest over', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 45, release: true });
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(30);
    expect(s.kpiHistory[0].production).toMatchObject({ started: 30, capacity: 30, overtime: 0, behind: 15 });
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(45);
    expect(s.docs.productionOrders[0].completedWeek).toBe(2);
  });

  it('does not start an order before its start week', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10, startWeek: 2, dueWeek: 2, release: true });
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(0);
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(10);
  });

  it('works on the earliest due order first', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 30, dueWeek: 3, release: true });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10, dueWeek: 1, release: true });
    s = advanceWeek(s).state;
    const [later, sooner] = s.docs.productionOrders;
    expect(sooner.qtyGood).toBe(10);
    expect(later.qtyGood).toBe(20);
  });

  it('stops when parts run out and names them', () => {
    let s = shop({ inventory: { 'FRM-CITY': 6, 'WHL-SET': 100, 'DRV-KIT': 100, 'BIKE-CITY': 0 } });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10, release: true });
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(6);
    expect(s.kpiHistory[0].shortParts).toEqual(['FRM-CITY']);
  });

  it('warns at release when the availability check finds missing parts', () => {
    const s = shop({ inventory: { 'FRM-CITY': 6, 'WHL-SET': 100, 'DRV-KIT': 100, 'BIKE-CITY': 0 } });
    const r = applyAction(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10, release: true });
    expect(r.error).toBeUndefined();
    expect(r.events.at(-1)?.kind).toBe('warning');
    expect(r.events.at(-1)?.text).toMatch(/4 city frames/);
  });

  it('counts parts already promised to earlier released orders in the availability check', () => {
    let s = shop({ inventory: { 'FRM-CITY': 20, 'WHL-SET': 100, 'DRV-KIT': 100, 'BIKE-CITY': 0 } });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 15, release: true });
    const r = applyAction(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10, dueWeek: 2, release: true });
    expect(r.events.at(-1)?.text).toMatch(/5 city frames/);
  });

  it('scraps one unit in every twenty at a 5% scrap rate, and writes off its parts', () => {
    let s = shop({ config: { scrapRate: 0.05 } });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 20, release: true });
    s = advanceWeek(s).state;
    const po = s.docs.productionOrders[0];
    expect(po).toMatchObject({ qtyGood: 19, qtyScrap: 1, status: 'completed' });
    expect(bikes(s)).toBe(19);
    // Scrapped units still used their parts.
    expect(s.inventory['FRM-CITY'].onHand).toBe(80);
    const scrap = s.finance.ledger.filter((e) => e.category === 'scrap');
    expect(scrap.map((e) => e.amount)).toEqual([-260]);
    // A write-off is a cost but moves no cash.
    expect(s.finance.cash).toBe(50000);
    expect(s.kpiHistory[0].totalCost).toBe(260);
  });

  it('sizes an order for its yield', () => {
    const s = shop({ config: { scrapRate: 0.05 } });
    expect(qtyForYield(s, 20)).toBe(22);
    expect(22 - scrapFor(s, 22)).toBeGreaterThanOrEqual(20);
    expect(21 - scrapFor(s, 21)).toBe(20);
    expect(qtyForYield(s, 19)).toBe(20);
    expect(qtyForYield(shop(), 20)).toBe(20);
  });

  it('builds on overtime and charges for it', () => {
    let s = shop();
    s = run(s, { type: 'setOvertime', units: 10 });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 36, release: true });
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(36);
    expect(s.kpiHistory[0].production).toMatchObject({ started: 36, capacity: 40, overtime: 6 });
    expect(s.finance.ledger.filter((e) => e.category === 'overtime').map((e) => e.amount)).toEqual([-240]);
    expect(s.finance.cash).toBe(50000 - 240);
    expect(s.kpiHistory[0].totalCost).toBe(240);
  });

  it('refuses overtime beyond what the crew can work', () => {
    expect(applyAction(shop(), { type: 'setOvertime', units: 11 }).error).toMatch(/at most 10/);
    expect(applyAction(shop({ config: { overtimeCapacity: 0 } }), { type: 'setOvertime', units: 5 }).error).toMatch(/no overtime/);
  });

  it('refuses orders for bought parts, in the past, or when the shop assembles automatically', () => {
    const s = shop();
    expect(applyAction(s, { type: 'createProductionOrder', materialId: 'FRM-CITY', qty: 5 }).error).toMatch(/no bill of materials/);
    expect(applyAction(advanceWeek(s).state, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 5, startWeek: 1 }).error).toMatch(/past/);
    expect(applyAction(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 5, startWeek: 3, dueWeek: 2 }).error).toMatch(/before the start/);
    expect(applyAction(makeState(), { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 5 }).error).toMatch(/Module 5/);
  });

  it('cancels an unstarted order and technically completes a started one', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 50, release: true });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 5, dueWeek: 4 });
    s = advanceWeek(s).state;
    const [big, small] = s.docs.productionOrders;
    s = run(s, { type: 'cancelProductionOrder', orderId: big.id });
    s = run(s, { type: 'cancelProductionOrder', orderId: small.id });
    expect(s.docs.productionOrders[0]).toMatchObject({ status: 'completed', qty: 30 });
    expect(s.docs.productionOrders[1].status).toBe('cancelled');
    s = advanceWeek(s).state;
    expect(bikes(s)).toBe(30);
  });

  it('ships customer orders from what production built', () => {
    let s = shop({ openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 20, requestedInWeeks: 1 }] });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 20, startWeek: 1, dueWeek: 2, release: true });
    s = advanceWeeks(s, 2).state;
    expect(s.docs.salesOrders[0].status).toBe('shipped');
    expect(summarizeRun(s.kpiHistory).otif).toBe(1);
  });
});

describe('production and MRP', () => {
  it('converts a production planned order into a production order', () => {
    let s = shop({
      inventory: { 'FRM-CITY': 100, 'WHL-SET': 100, 'DRV-KIT': 100, 'BIKE-CITY': 0 },
      openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 15, requestedInWeeks: 2 }],
    });
    s = run(s, { type: 'runMrp', materialId: 'BIKE-CITY' });
    const plo = s.docs.plannedOrders.find((p) => p.kind === 'production')!;
    expect(plo.qty).toBe(15);
    s = run(s, { type: 'convertPlannedOrder', plannedOrderId: plo.id });
    const po = s.docs.productionOrders[0];
    expect(po).toMatchObject({ materialId: 'BIKE-CITY', qty: 15, dueWeek: 3, status: 'created', plannedOrderId: plo.id });
    // The production order now covers the need, so MRP plans nothing more.
    s = run(s, { type: 'runMrp', materialId: 'BIKE-CITY' });
    expect(s.docs.plannedOrders.filter((p) => p.status === 'open')).toHaveLength(0);
  });

  it('lists production orders as receipts and their unused parts as reservations', () => {
    let s = shop({ config: { scrapRate: 0.05 } });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 20, startWeek: 2, dueWeek: 3 });
    const bikeRows = stockRequirements(s, 'BIKE-CITY');
    expect(bikeRows.find((r) => r.kind === 'productionOrder')).toMatchObject({ week: 3, qty: 19 });
    const frameRows = stockRequirements(s, 'FRM-CITY');
    expect(frameRows.find((r) => r.kind === 'reservation')).toMatchObject({ week: 2, qty: -20 });
    expect(expectedGood(s, s.docs.productionOrders[0])).toBe(19);
  });
});

describe('capacity plan', () => {
  it('schedules open orders forward and flags the ones that finish late', () => {
    let s = shop();
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 20, dueWeek: 1, release: true });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 40, startWeek: 2, dueWeek: 2 });
    const plan = capacityPlan(s, 4);
    expect(plan.weeks.map((w) => w.total)).toEqual([20, 30, 10, 0]);
    const late = plan.orders.filter((o) => o.late).map((o) => o.orderId);
    expect(late).toEqual([s.docs.productionOrders[1].id]);
    expect(plan.orders[1].finishWeek).toBe(3);
  });
});

describe('production debrief', () => {
  const metro = (qty: number, inWeeks: number) => ({ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty, requestedInWeeks: inWeeks });

  it('blames capacity when the shop was full and still behind', () => {
    let s = shop({ openSalesOrders: [metro(45, 0)] });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 45, release: true });
    s = advanceWeek(s).state;
    const chain = explainRun(s).find((c) => c.kpis.includes('otif'));
    expect(chain?.fix).toBe('add-capacity');
  });

  it('blames an order that was never released', () => {
    let s = shop({ openSalesOrders: [metro(10, 0)] });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 10 });
    s = advanceWeek(s).state;
    const chain = explainRun(s).find((c) => c.kpis.includes('otif'));
    expect(chain?.fix).toBe('plan-production');
    expect(chain?.links[1].text).toMatch(/never released/);
  });

  it('blames scrap when every order finished but yield fell short', () => {
    let s = shop({ openSalesOrders: [metro(20, 0)], config: { scrapRate: 0.05 } });
    s = run(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 20, release: true });
    s = advanceWeek(s).state;
    const chain = explainRun(s).find((c) => c.kpis.includes('otif'));
    expect(chain?.fix).toBe('plan-for-scrap');
  });

  it('blames missing orders when nothing covered the demand', () => {
    let s = shop({ openSalesOrders: [metro(10, 0)] });
    s = advanceWeek(s).state;
    expect(explainRun(s).find((c) => c.kpis.includes('otif'))?.fix).toBe('plan-production');
  });
});
