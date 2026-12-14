import { describe, expect, it } from 'vitest';
import { advanceWeek, advanceWeeks } from '../tick';
import { applyAction } from '../reducer';
import { eoq, lotSize, planningOf, stockRequirements } from '../processes/planning';
import { upgradeState } from '../state';
import { makeState } from './fixtures';
import { run } from './helpers';

/** Week 5, 8 bikes in stock, 30 bikes ordered for week 7 and a forecast of 10 for week 8. */
function mrpState() {
  return makeState({
    startWeek: 5,
    inventory: { 'BIKE-CITY': 8, 'FRM-CITY': 10, 'WHL-SET': 40, 'DRV-KIT': 4 },
    config: {
      demand: [],
      weeklyOverhead: 0,
      holdingRatePerWeek: 0,
      finishedGoodsTarget: 0,
      forecast: [{ materialId: 'BIKE-CITY', week: 8, qty: 10 }],
    },
    openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 30, requestedInWeeks: 2 }],
    openPurchaseOrders: [{ id: 'PO-4600', vendorId: 'V-SUMMIT', lines: [{ materialId: 'FRM-CITY', qty: 6 }], dueInWeeks: 1, lockedArrival: true }],
  });
}

const planned = (s: ReturnType<typeof makeState>, materialId: string) => s.docs.plannedOrders.filter((p) => p.materialId === materialId && p.status === 'open');

describe('MRP', () => {
  it('nets the bike requirement against stock and explodes the BOM', () => {
    const s = run(mrpState(), { type: 'runMrp' });
    const bikes = planned(s, 'BIKE-CITY');
    // Week 7: 30 ordered, 8 in stock -> 22. Week 8: forecast 10 -> 10.
    expect(bikes.map((p) => [p.week, p.qty, p.kind])).toEqual([[7, 22, 'production'], [8, 10, 'production']]);
    // Frames: 10 + 6 on order = 16 against 22 in week 7 -> 6, then 10 in week 8. Cheapest seller is Coastal, 3 weeks.
    expect(planned(s, 'FRM-CITY').map((p) => [p.week, p.qty, p.startWeek])).toEqual([[7, 6, 4], [8, 10, 5]]);
    // Wheels: 40 cover all 32, so no planned order.
    expect(planned(s, 'WHL-SET')).toHaveLength(0);
    // Drivetrains: cheapest seller is Coastal (3 weeks), so week 7 should have started in week 4.
    const drv = planned(s, 'DRV-KIT');
    expect(drv.map((p) => [p.week, p.qty])).toEqual([[7, 18], [8, 10]]);
    expect(drv[0].exception).toMatch(/start date in the past/i);
    expect(s.mrpRuns).toHaveLength(1);
  });

  it('replaces open planned orders on the next run, and keeps converted ones', () => {
    let s = run(mrpState(), { type: 'runMrp' });
    const frame = planned(s, 'FRM-CITY')[0];
    s = run(s, { type: 'convertPlannedOrder', plannedOrderId: frame.id });
    const pr = s.docs.prs.at(-1)!;
    expect(pr).toMatchObject({ status: 'open', needWeek: 7, plannedOrderId: frame.id });
    expect(pr.lines[0]).toMatchObject({ materialId: 'FRM-CITY', qty: 6 });
    s = run(s, { type: 'runMrp' });
    // The requisition now covers week 7, so only week 8 is planned again.
    expect(planned(s, 'FRM-CITY').map((p) => [p.week, p.qty])).toEqual([[8, 10]]);
    expect(s.docs.plannedOrders.filter((p) => p.status === 'converted')).toHaveLength(1);
    const rows = stockRequirements(s, 'FRM-CITY');
    expect(rows.map((r) => r.kind)).toEqual(['stock', 'po', 'requisition', 'dependent', 'plannedOrder', 'dependent']);
    expect(rows.at(-1)!.available).toBe(0);
  });

  it('refuses to convert a production planned order', () => {
    const s = run(mrpState(), { type: 'runMrp' });
    const r = applyAction(s, { type: 'convertPlannedOrder', plannedOrderId: planned(s, 'BIKE-CITY')[0].id });
    expect(r.error).toMatch(/production order/i);
  });

  it('keeps safety stock and rounds to a fixed lot size', () => {
    let s = run(mrpState(), { type: 'setPlanningParams', materialId: 'WHL-SET', safetyStock: 15, lotSizing: 'FX', fixedLotSize: 20 });
    s = run(s, { type: 'runMrp', materialId: 'BIKE-CITY' });
    s = run(s, { type: 'runMrp', materialId: 'WHL-SET' });
    // 40 - 22 = 18 in week 7 (above 15); 18 - 10 = 8 in week 8 -> short 7 of safety stock -> one lot of 20.
    expect(planned(s, 'WHL-SET').map((p) => [p.week, p.qty])).toEqual([[8, 20]]);
    expect(lotSize(planningOf(s.master.materials.find((m) => m.id === 'WHL-SET')!), 41)).toBe(60);
  });

  it('plans reorder-point materials from the stock position', () => {
    let s = run(mrpState(), { type: 'setPlanningParams', materialId: 'DRV-KIT', mrpType: 'VB', reorderPoint: 12 });
    s = run(s, { type: 'runMrp', materialId: 'DRV-KIT' });
    // Position 4 <= 12: order up to twice the reorder point.
    expect(planned(s, 'DRV-KIT').map((p) => p.qty)).toEqual([20]);
    expect(applyAction(s, { type: 'setPlanningParams', materialId: 'FRM-CITY', mrpType: 'VB', reorderPoint: null }).error).toMatch(/needs a reorder point/);
  });

  it('skips materials without an MRP view', () => {
    let s = run(mrpState(), { type: 'createMaterial', id: 'BELL', name: 'Bell', materialType: 'raw', views: { purchasing: true, accounting: true }, standardCost: 4 });
    s = run(s, { type: 'runMrp' });
    expect(s.mrpRuns.at(-1)!.messages.join(' ')).toMatch(/BELL: no MRP view/);
  });
});

describe('automatic reorders', () => {
  it('orders from the preferred vendor when the stock position reaches the reorder point, and charges the order cost', () => {
    let s = makeState({
      inventory: { 'BIKE-CITY': 0, 'FRM-CITY': 50, 'WHL-SET': 12, 'DRV-KIT': 50 },
      config: { demand: [], weeklyOverhead: 0, holdingRatePerWeek: 0, finishedGoodsTarget: 0, autoReorder: true, orderCostPerPo: 50 },
      materialOverrides: { 'WHL-SET': { reorderPoint: 15, lotSizing: 'FX', fixedLotSize: 30, preferredVendorId: 'V-APEX' } },
    });
    const cash = s.finance.cash;
    s = advanceWeek(s).state;
    const po = s.docs.pos.at(-1)!;
    expect(po).toMatchObject({ vendorId: 'V-APEX', auto: true });
    expect(po.lines[0]).toMatchObject({ materialId: 'WHL-SET', qty: 30 });
    expect(s.finance.cash).toBe(cash - 50);
    expect(s.audit.posWithoutRequisition).toBe(0);
    // Position is now 42, so no second order next week.
    s = advanceWeek(s).state;
    expect(s.docs.pos).toHaveLength(1);
  });

  it('pays matched invoices on their due week', () => {
    let s = makeState({
      config: { demand: [], weeklyOverhead: 0, holdingRatePerWeek: 0, finishedGoodsTarget: 0, autoReceive: true, autoPayInvoices: true },
      openPurchaseOrders: [{ vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 10 }], dueInWeeks: 1, lockedArrival: true }],
    });
    s = advanceWeeks(s, 7).state;
    const inv = s.docs.invoices[0];
    expect(inv.paid).toBe(true);
    expect(s.audit.invoicesPastDue).toBe(0);
  });
});

describe('master data', () => {
  it('a material without the purchasing view cannot be ordered until the view is added', () => {
    let s = makeState({ extraMaterials: [{ id: 'LGT-SET', name: 'Light set', type: 'raw', uom: 'ea', standardCost: 18, views: { purchasing: false } }], vendorOverrides: { 'V-APEX': { prices: { 'WHL-SET': 80, 'DRV-KIT': 60, 'LGT-SET': 18 } } } });
    const po = { type: 'createPurchaseOrder' as const, vendorId: 'V-APEX', lines: [{ materialId: 'LGT-SET', qty: 20 }] };
    expect(applyAction(s, po).error).toMatch(/purchasing view is missing/);
    s = run(s, { type: 'changeMaterial', materialId: 'LGT-SET', views: { purchasing: true } });
    s = run(s, po);
    expect(s.docs.pos.at(-1)!.lines[0].materialId).toBe('LGT-SET');
  });

  it('creates a material and a supplier that sells it', () => {
    let s = makeState();
    expect(applyAction(s, { type: 'createMaterial', id: 'BELL', name: 'Bell', materialType: 'raw', views: { purchasing: true, accounting: true } }).error).toMatch(/standard price/);
    s = run(s, { type: 'createMaterial', id: 'bell', name: 'Bell', materialType: 'raw', views: { purchasing: true, mrp: true, accounting: true }, standardCost: 4, safetyStock: 10 });
    expect(s.master.materials.at(-1)).toMatchObject({ id: 'BELL', safetyStock: 10, createdWeek: 1 });
    expect(s.inventory.BELL.onHand).toBe(0);
    expect(applyAction(s, { type: 'createMaterial', id: 'BELL', name: 'Bell', materialType: 'raw', views: {} }).error).toMatch(/already exists/);
    s = run(s, { type: 'createVendor', name: 'Brightline Bells', leadTimeWeeks: 1, paymentTerms: 'NET30', prices: { BELL: 4.2 } });
    const v = s.master.vendors.at(-1)!;
    expect(v.id).toBe('V-100001');
    s = run(s, { type: 'createPurchaseOrder', vendorId: v.id, lines: [{ materialId: 'BELL', qty: 50 }] });
    expect(s.docs.pos.at(-1)!.lines[0].unitPrice).toBe(4.2);
    expect(applyAction(s, { type: 'createVendor', name: 'brightline bells', leadTimeWeeks: 1, paymentTerms: 'NET30', prices: {} }).error).toMatch(/already exists/);
  });

  it('a goods receipt needs the accounting view', () => {
    let s = makeState({
      extraMaterials: [{ id: 'LGT-SET', name: 'Light set', type: 'raw', uom: 'ea', standardCost: 18 }],
      vendorOverrides: { 'V-APEX': { prices: { 'WHL-SET': 80, 'DRV-KIT': 60, 'LGT-SET': 18 } } },
      openPurchaseOrders: [{ vendorId: 'V-APEX', lines: [{ materialId: 'LGT-SET', qty: 10 }], dueInWeeks: 1, lockedArrival: true }],
    });
    s = advanceWeek(s).state;
    s.master.materials.find((m) => m.id === 'LGT-SET')!.views = { accounting: false };
    expect(applyAction(s, { type: 'postGoodsReceipt', shipmentId: s.docs.shipments[0].id }).error).toMatch(/accounting view/);
  });

  it('older saves gain planned orders and MRP runs', () => {
    const s = makeState() as unknown as Record<string, unknown> & { docs: Record<string, unknown>; counters: Record<string, unknown> };
    delete s.mrpRuns;
    delete s.docs.plannedOrders;
    delete s.counters.pln;
    const up = upgradeState(s as never);
    expect(up.mrpRuns).toEqual([]);
    expect(up.docs.plannedOrders).toEqual([]);
    expect(up.counters.pln).toBe(1000);
  });
});

describe('EOQ', () => {
  it('matches the worked example in the lesson', () => {
    // 10 wheel sets a week, $50 per order, $80 x 0.5% x 52 = $20.80 a year to hold one.
    expect(eoq(520, 50, 20.8)).toBeCloseTo(50, 5);
  });
});
