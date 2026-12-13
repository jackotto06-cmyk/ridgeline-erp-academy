import { describe, expect, it } from 'vitest';
import { advanceWeek } from '../tick';
import { applyAction } from '../reducer';
import { makeState } from './fixtures';
import { inventoryValue } from '../state';

describe('inventory', () => {
  it('values stock at standard cost', () => {
    const s = makeState();
    expect(inventoryValue(s)).toBe(10 * 120 + 10 * 80 + 10 * 60);
  });

  it('assembles bikes from components to cover open orders', () => {
    const s = makeState({ openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 4, requestedInWeeks: 0 }] });
    const { state } = advanceWeek(s);
    expect(state.inventory['FRM-CITY'].onHand).toBe(6);
    expect(state.inventory['WHL-SET'].onHand).toBe(6);
    expect(state.inventory['BIKE-CITY'].onHand).toBe(0); // built 4 then shipped 4
  });

  it('never builds more than the scarcest component allows', () => {
    const s = makeState({
      inventory: { 'FRM-CITY': 3, 'WHL-SET': 10, 'DRV-KIT': 10 },
      openSalesOrders: [{ customerId: 'C-METRO', materialId: 'BIKE-CITY', qty: 8, requestedInWeeks: 0 }],
    });
    const { state } = advanceWeek(s);
    expect(state.inventory['FRM-CITY'].onHand).toBe(0);
    expect(state.inventory['BIKE-CITY'].onHand).toBe(3);
    for (const rec of Object.values(state.inventory)) expect(rec.onHand).toBeGreaterThanOrEqual(0);
  });

  it('adds only good units to stock on goods receipt', () => {
    let s = makeState({
      vendorOverrides: { 'V-APEX': { onTimeRate: 1, qualityRate: 0.5, invoiceErrorRate: 0 } },
    });
    s = applyAction(s, { type: 'createPurchaseOrder', vendorId: 'V-APEX', lines: [{ materialId: 'WHL-SET', qty: 40 }] }).state;
    s = advanceWeek(s).state;
    const shp = s.docs.shipments[0];
    const damaged = shp.lines[0].qtyDamaged;
    expect(damaged).toBeGreaterThan(0);
    s = applyAction(s, { type: 'postGoodsReceipt', shipmentId: shp.id }).state;
    expect(s.inventory['WHL-SET'].onHand).toBe(10 + 40 - damaged);
  });

  it('does not change the input state', () => {
    const s = makeState();
    const before = JSON.stringify(s);
    advanceWeek(s);
    applyAction(s, { type: 'createRequisition', lines: [{ materialId: 'FRM-CITY', qty: 5 }] });
    expect(JSON.stringify(s)).toBe(before);
  });
});
