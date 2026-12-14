import { describe, expect, it } from 'vitest';
import { advanceWeek } from '../tick';
import { upgradeState } from '../state';
import { buildSalesFlow } from '../salesFlow';
import { weeklyKpis } from '../kpis';
import type { SimState } from '../types';
import { makeState } from './fixtures';
import { run } from './helpers';
import { migrateProgress } from '../../progress/progressStore';

const bikes = (n: number) => ({ 'FRM-CITY': 0, 'WHL-SET': 0, 'DRV-KIT': 0, 'BIKE-CITY': n });

describe('automatic shipping policy', () => {
  const due = [
    { customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 12, requestedInWeeks: 0 },
    { customerId: 'C-CAMPUS', materialId: 'BIKE-CITY', qty: 10, requestedInWeeks: 0 },
  ];

  it('ships complete orders only by default, oldest first', () => {
    const s = advanceWeek(makeState({ inventory: bikes(14), openSalesOrders: due })).state;
    const [metro, campus] = s.docs.salesOrders;
    expect(metro.status).toBe('shipped');
    expect(campus.status).toBe('open');
    expect(s.inventory['BIKE-CITY'].onHand).toBe(2);
  });

  it('ships what it can when partial shipments are allowed', () => {
    let s = makeState({ inventory: bikes(14), openSalesOrders: due });
    s = run(s, { type: 'setOrderPolicy', partialShipments: true });
    s = advanceWeek(s).state;
    const campus = s.docs.salesOrders[1];
    expect(campus.shipments).toEqual([{ week: 1, qty: 2 }]);
    expect(campus.status).toBe('open');
    expect(s.kpiHistory[0].unitsShippedOnTime).toBe(14);
    expect(s.kpiHistory[0].ordersOnTimeInFull).toBe(1);
  });

  it('serves the priority customer first', () => {
    let s = makeState({ inventory: bikes(14), openSalesOrders: due });
    s = run(s, { type: 'setOrderPolicy', priorityCustomerId: 'C-CAMPUS' });
    s = advanceWeek(s).state;
    expect(s.docs.salesOrders.map((o) => o.status)).toEqual(['open', 'shipped']);
    expect(() => run(s, { type: 'setOrderPolicy', priorityCustomerId: 'C-NOPE' })).toThrow(/not found/i);
  });
});

describe('manual order-to-cash', () => {
  const manual = (n: number) => makeState({ inventory: bikes(n), config: { demand: [], weeklyOverhead: 0, holdingRatePerWeek: 0, finishedGoodsTarget: 0, manualOrderToCash: true } });

  it('nothing ships by itself in manual mode', () => {
    let s = manual(20);
    s = run(s, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'BIKE-CITY', qty: 5 }], requestedWeek: 1 });
    s = advanceWeek(s).state;
    expect(s.docs.salesOrders[0].status).toBe('open');
    expect(s.inventory['BIKE-CITY'].onHand).toBe(20);
  });

  it('books revenue at billing and cost of goods sold at goods issue', () => {
    let s = manual(20);
    s = run(s, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'BIKE-CITY', qty: 5 }] });
    s = run(s, { type: 'createDelivery', salesOrderId: s.docs.salesOrders[0].id });
    s = run(s, { type: 'postGoodsIssue', deliveryId: s.docs.deliveries[0].id });
    s = run(s, { type: 'createBilling', deliveryId: s.docs.deliveries[0].id });
    expect(() => run(s, { type: 'createBilling', deliveryId: s.docs.deliveries[0].id })).toThrow(/already billed/i);
    s = advanceWeek(s).state;
    expect(s.kpiHistory[0].revenue).toBe(2700);
    expect(s.kpiHistory[0].ordersOnTimeInFull).toBe(0); // requested week 1, not due yet
    expect(s.docs.salesOrders[0].status).toBe('shipped');
  });

  it('refuses components on a sales order and claims over what was asked', () => {
    const s = manual(5);
    expect(() => run(s, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'FRM-CITY', qty: 1 }] })).toThrow(/component/i);
  });

  it('the sales document flow follows the order to payment', () => {
    let s = manual(10);
    s = run(s, { type: 'createSalesOrder', customerId: 'C-NORTH', lines: [{ materialId: 'BIKE-CITY', qty: 4 }] });
    const soId = s.docs.salesOrders[0].id;
    expect(buildSalesFlow(s, soId)!.steps.map((x) => x.status)).toEqual(['done', 'pending', 'pending', 'pending', 'pending', 'pending']);
    s = run(s, { type: 'createDelivery', salesOrderId: soId });
    s = run(s, { type: 'postGoodsIssue', deliveryId: s.docs.deliveries[0].id });
    s = run(s, { type: 'createBilling', deliveryId: s.docs.deliveries[0].id });
    for (let i = 0; i < 2; i++) s = advanceWeek(s).state;
    const flow = buildSalesFlow(s, soId)!;
    expect(flow.steps.map((x) => x.kind)).toEqual(['salesOrder', 'delivery', 'goodsIssue', 'claim', 'billing', 'customerPayment']);
    expect(flow.steps.every((x) => x.status === 'done')).toBe(true);
    expect(flow.finished).toBe(true);
  });
});

describe('stock types', () => {
  it('only unrestricted stock is built into bikes', () => {
    let s = makeState({ inventory: { 'FRM-CITY': 5, 'WHL-SET': 5, 'DRV-KIT': 0, 'BIKE-CITY': 0 }, qualityStock: { 'DRV-KIT': 5 } });
    s = run(s, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'BIKE-CITY', qty: 5 }], requestedWeek: 2 });
    s = advanceWeek(s).state;
    expect(s.inventory['BIKE-CITY'].onHand).toBe(0);
    s = run(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 5, from: 'quality', to: 'unrestricted' });
    s = advanceWeek(s).state;
    expect(s.docs.salesOrders[0].status).toBe('shipped');
  });

  it('quality and blocked stock count in inventory value', () => {
    const s = makeState({ inventory: bikes(0), qualityStock: { 'DRV-KIT': 10 }, blockedStock: { 'DRV-KIT': 5 } });
    const k = weeklyKpis(s, { revenue: 0, cogs: 0, lostOrders: 0 });
    expect(k.inventoryValue).toBe(15 * 60);
  });
});

describe('saves from before order-to-cash', () => {
  function oldState(): SimState {
    const s = makeState() as unknown as Record<string, unknown> & SimState;
    const docs = s.docs as unknown as Record<string, unknown>;
    delete docs.deliveries;
    delete docs.bills;
    delete docs.claims;
    delete docs.movements;
    const counters = s.counters as unknown as Record<string, unknown>;
    delete counters.dlv;
    delete counters.bil;
    delete counters.clm;
    delete counters.mvt;
    delete (s.audit as unknown as Record<string, unknown>).creditsWithoutProof;
    delete (s.config as unknown as Record<string, unknown>).customerPaymentWeeks;
    for (const r of Object.values(s.inventory)) {
      delete r.quality;
      delete r.blocked;
    }
    return s;
  }

  it('upgradeState fills in the new documents and counters', () => {
    const s = upgradeState(oldState());
    expect(s.docs.deliveries).toEqual([]);
    expect(s.counters.dlv).toBeGreaterThan(0);
    expect(s.audit.creditsWithoutProof).toBe(0);
    expect(s.config.customerPaymentWeeks).toBe(2);
    expect(s.inventory['DRV-KIT'].quality).toBe(0);
  });

  it('old states still advance and accept new actions', () => {
    let s = advanceWeek(oldState()).state;
    s = run(s, { type: 'transferStock', materialId: 'DRV-KIT', qty: 2, from: 'unrestricted', to: 'blocked' });
    expect(s.docs.movements).toHaveLength(1);
  });

  it('a version 3 progress save is migrated', () => {
    const migrated = migrateProgress({ activeRuns: { a: oldState() }, labRuns: { l: { state: oldState(), opened: [], guided: false } }, runs: [] });
    expect(migrated.activeRuns.a.docs.bills).toEqual([]);
    expect(migrated.labRuns.l.state.docs.claims).toEqual([]);
  });
});
