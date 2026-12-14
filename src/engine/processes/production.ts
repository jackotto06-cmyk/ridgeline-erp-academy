// Simple assembly: each week the shop builds finished goods from components,
// limited by capacity and by the parts on hand. Module 5 will add work orders and scrap.

import type { SimEvent, SimState } from '../types';
import { getMaterial } from '../state';
import { shippedQty } from './orderToCash';

/** How many units of a finished good the components on hand allow. */
export function buildableFromParts(state: SimState, parentId: string): number {
  const bom = state.master.boms.find((b) => b.parentId === parentId);
  if (!bom) return 0;
  return Math.min(
    ...bom.lines.map((l) => Math.floor((state.inventory[l.componentId]?.onHand ?? 0) / l.qty)),
  );
}

/** Units needed for open orders plus the finished-goods target, minus what is on hand. */
export function buildNeed(state: SimState, parentId: string): number {
  // Units still to ship: partial shipments already left.
  const openQty = state.docs.salesOrders
    .filter((o) => o.status === 'open')
    .reduce((s, o) => {
      const units = o.lines.filter((l) => l.materialId === parentId).reduce((a, l) => a + l.qty, 0);
      return s + (o.lines.length === 1 ? Math.max(0, units - shippedQty(o)) : units);
    }, 0);
  const onHand = state.inventory[parentId]?.onHand ?? 0;
  return Math.max(0, openQty + state.config.finishedGoodsTarget - onHand);
}

/**
 * Assemble finished goods for this week. Mutates the draft state.
 * Returns units built and the parts that ran out and stopped assembly.
 */
export function assemble(state: SimState, events: SimEvent[]): { built: number; shortParts: string[] } {
  let capacity = state.config.assemblyCapacity;
  let totalBuilt = 0;
  const shortParts: string[] = [];
  for (const bom of state.master.boms) {
    const need = buildNeed(state, bom.parentId);
    const canBuild = buildableFromParts(state, bom.parentId);
    const qty = Math.min(need, canBuild, capacity);
    if (need > canBuild && canBuild < capacity) {
      for (const l of bom.lines) {
        const limit = Math.floor((state.inventory[l.componentId]?.onHand ?? 0) / l.qty);
        if (limit === canBuild && !shortParts.includes(l.componentId)) shortParts.push(l.componentId);
      }
    }
    if (qty > 0) {
      for (const l of bom.lines) state.inventory[l.componentId].onHand -= l.qty * qty;
      state.inventory[bom.parentId].onHand += qty;
      capacity -= qty;
      totalBuilt += qty;
      events.push({
        week: state.week,
        kind: 'info',
        text: `Assembled ${qty} ${getMaterial(state, bom.parentId).name.toLowerCase()}s.`,
      });
    }
    if (need > qty && canBuild < need && canBuild < state.config.assemblyCapacity) {
      const short = bom.lines
        .filter((l) => (state.inventory[l.componentId]?.onHand ?? 0) < l.qty)
        .map((l) => getMaterial(state, l.componentId).name.toLowerCase());
      if (short.length) {
        events.push({
          week: state.week,
          kind: 'warning',
          text: `Assembly stopped short: ran out of ${short.join(' and ')}.`,
        });
      }
    }
  }
  return { built: totalBuilt, shortParts };
}
