// Planning (Module 4): MRP with BOM explosion, reorder-point planning and the
// stock/requirements list. MRP works in weekly buckets, the way the rest of the
// simulation does, and plans to infinite capacity, like a real MRP run.

import type { LotSizing, Material, MrpType, PlannedOrder, SimEvent, SimState, Vendor } from '../types';
import { getMaterial, hasView, nextId, onOrder, round2 } from '../state';
import { orderQty, shippedQty } from './orderToCash';
import { expectedGood, toStart } from './production';

export const DEFAULT_MRP_HORIZON = 8;

export type PlanningView = {
  mrpType: MrpType;
  safetyStock: number;
  reorderPoint: number;
  lotSizing: LotSizing;
  fixedLotSize: number;
  minLotSize: number;
};

/** A material's MRP view with defaults filled in. */
export function planningOf(m: Material): PlanningView {
  return {
    mrpType: m.mrpType ?? 'PD',
    safetyStock: m.safetyStock ?? 0,
    reorderPoint: m.reorderPoint ?? 0,
    lotSizing: m.lotSizing ?? 'EX',
    fixedLotSize: m.fixedLotSize ?? 0,
    minLotSize: m.minLotSize ?? 0,
  };
}

/** Built in-house when it has a bill of materials, bought otherwise. */
export function procurementKind(state: SimState, materialId: string): 'production' | 'purchase' {
  return state.master.boms.some((b) => b.parentId === materialId) ? 'production' : 'purchase';
}

/** The vendor MRP and automatic reorders use: the preferred one, or the cheapest that sells it. */
export function sourceVendor(state: SimState, materialId: string): Vendor | undefined {
  const m = getMaterial(state, materialId);
  const sellers = state.master.vendors.filter((v) => v.prices[materialId] !== undefined);
  const preferred = sellers.find((v) => v.id === m.preferredVendorId);
  return preferred ?? [...sellers].sort((a, b) => a.prices[materialId] - b.prices[materialId])[0];
}

/** Planned delivery time in weeks. Assembly finishes inside a week, so in-house lead time is 0. */
export function leadTimeOf(state: SimState, materialId: string): number {
  if (procurementKind(state, materialId) === 'production') return 0;
  return sourceVendor(state, materialId)?.leadTimeWeeks ?? 1;
}

/** Round a shortfall up to the material's lot size. */
export function lotSize(p: PlanningView, shortfall: number): number {
  if (shortfall <= 0) return 0;
  let qty = p.lotSizing === 'FX' && p.fixedLotSize > 0 ? Math.ceil(shortfall / p.fixedLotSize) * p.fixedLotSize : shortfall;
  qty = Math.max(qty, p.minLotSize);
  return Math.ceil(qty);
}

/**
 * Quantity for a reorder-point order: the fixed lot size if there is one, otherwise enough
 * to bring the stock position back up to twice the reorder point.
 */
export function reorderQty(p: PlanningView, position: number): number {
  if (p.lotSizing === 'FX' && p.fixedLotSize > 0) return Math.max(p.fixedLotSize, p.minLotSize);
  return Math.max(1, p.minLotSize, 2 * p.reorderPoint - position);
}

/** Stock position for reorder-point planning: usable and inspection stock plus everything on order. */
export function stockPosition(state: SimState, materialId: string): number {
  const rec = state.inventory[materialId];
  const prs = state.docs.prs
    .filter((pr) => pr.status === 'open' || pr.status === 'approved')
    .reduce((s, pr) => s + pr.lines.filter((l) => l.materialId === materialId).reduce((a, l) => a + l.qty, 0), 0);
  return (rec?.onHand ?? 0) + (rec?.quality ?? 0) + (onOrder(state)[materialId] ?? 0) + prs;
}

// ---------- The stock/requirements list ----------

export type ReqRowKind =
  | 'stock'
  | 'salesOrder'
  | 'forecast'
  | 'dependent'
  | 'reservation'
  | 'po'
  | 'dock'
  | 'requisition'
  | 'productionOrder'
  | 'plannedOrder';

export type ReqRow = {
  week: number;
  kind: ReqRowKind;
  /** The MRP element label, as the system lists it. */
  element: string;
  docId?: string;
  /** Receipts are positive, requirements negative. */
  qty: number;
  /** Available quantity after this row. */
  available: number;
  /** Planned order this row is, for the convert button. */
  plannedOrder?: PlannedOrder;
  note?: string;
};

type Element = Omit<ReqRow, 'available'>;

/** Requirements for a finished good: customer orders, and the forecast where it is larger (orders consume the forecast). */
function independentRequirements(state: SimState, materialId: string): Element[] {
  const W = state.week;
  const out: Element[] = [];
  const ordersByWeek: Record<number, number> = {};
  for (const so of state.docs.salesOrders) {
    if (so.status !== 'open') continue;
    const line = so.lines.find((l) => l.materialId === materialId);
    if (!line) continue;
    const open = so.lines.length === 1 ? Math.max(0, orderQty(so) - shippedQty(so)) : line.qty;
    if (!open) continue;
    const week = Math.max(W, so.requestedWeek);
    ordersByWeek[week] = (ordersByWeek[week] ?? 0) + open;
    out.push({
      week,
      kind: 'salesOrder',
      element: so.requestedWeek < W ? 'CusOrd (past due)' : 'CusOrd',
      docId: so.id,
      qty: -open,
      note: state.master.customers.find((c) => c.id === so.customerId)?.name,
    });
  }
  for (const f of state.config.forecast ?? []) {
    if (f.materialId !== materialId || f.week < W) continue;
    const rest = f.qty - (ordersByWeek[f.week] ?? 0);
    if (rest > 0) {
      out.push({ week: f.week, kind: 'forecast', element: 'IndReq', qty: -rest, note: `Forecast ${f.qty}, of which ${f.qty - rest} already ordered` });
    }
  }
  return out;
}

/**
 * Component requirements from the open production planned orders of every parent, and
 * reservations for the parts open production orders have not used yet.
 */
function dependentRequirements(state: SimState, materialId: string): Element[] {
  const W = state.week;
  const out: Element[] = [];
  for (const po of state.docs.productionOrders ?? []) {
    if (po.status !== 'created' && po.status !== 'released') continue;
    const line = state.master.boms.find((b) => b.parentId === po.materialId)?.lines.find((l) => l.componentId === materialId);
    const rest = toStart(po);
    if (!line || !rest) continue;
    out.push({
      week: Math.max(W, po.startWeek),
      kind: 'reservation',
      element: 'OrdRes',
      docId: po.id,
      qty: -rest * line.qty,
      note: `For production order ${po.id}${po.status === 'created' ? ' (not released)' : ''}`,
    });
  }
  for (const plo of state.docs.plannedOrders) {
    if (plo.kind !== 'production' || plo.status !== 'open') continue;
    const bom = state.master.boms.find((b) => b.parentId === plo.materialId);
    const line = bom?.lines.find((l) => l.componentId === materialId);
    if (!line) continue;
    out.push({
      week: Math.max(W, plo.startWeek),
      kind: 'dependent',
      element: 'DepReq',
      docId: plo.id,
      qty: -plo.qty * line.qty,
      note: `For ${plo.qty} ${getMaterial(state, plo.materialId).name.toLowerCase()}s`,
    });
  }
  return out;
}

/** Firm receipts: open POs, goods on the dock, open requisitions. */
function firmReceipts(state: SimState, materialId: string): Element[] {
  const W = state.week;
  const out: Element[] = [];
  for (const po of state.docs.pos) {
    const line = po.lines.find((l) => l.materialId === materialId);
    if (!line) continue;
    if (po.status === 'open') {
      out.push({ week: Math.max(W, po.expectedWeek), kind: 'po', element: 'POitem', docId: po.id, qty: line.qty, note: state.master.vendors.find((v) => v.id === po.vendorId)?.name });
    } else if (po.status === 'shipped') {
      const shp = state.docs.shipments.find((s) => s.poId === po.id && !s.received);
      const sl = shp?.lines.find((l) => l.materialId === materialId);
      if (shp && sl) out.push({ week: W, kind: 'dock', element: 'Shpmnt', docId: po.id, qty: sl.qtyShipped - sl.qtyDamaged, note: 'On the dock, goods receipt not posted' });
    }
  }
  for (const po of state.docs.productionOrders ?? []) {
    if (po.materialId !== materialId) continue;
    const qty = expectedGood(state, po);
    if (!qty) continue;
    out.push({
      week: Math.max(W, po.dueWeek),
      kind: 'productionOrder',
      element: 'PrdOrd',
      docId: po.id,
      qty,
      note: po.status === 'created' ? 'Created, not released' : po.qtyScrap ? `Released, ${po.qtyScrap} scrapped so far` : 'Released',
    });
  }
  const lead = leadTimeOf(state, materialId);
  for (const pr of state.docs.prs) {
    if (pr.status !== 'open' && pr.status !== 'approved') continue;
    const line = pr.lines.find((l) => l.materialId === materialId);
    if (!line) continue;
    out.push({ week: Math.max(W, pr.needWeek ?? pr.week + lead), kind: 'requisition', element: 'PurRqs', docId: pr.id, qty: line.qty, note: pr.status === 'open' ? 'Waiting for release' : 'Released' });
  }
  return out;
}

function plannedReceipts(state: SimState, materialId: string): Element[] {
  return state.docs.plannedOrders
    .filter((p) => p.materialId === materialId && p.status === 'open')
    .map((p) => ({ week: Math.max(state.week, p.week), kind: 'plannedOrder' as const, element: 'PldOrd', docId: p.id, qty: p.qty, plannedOrder: p, note: p.exception }));
}

const ORDER: Record<ReqRowKind, number> = {
  stock: 0,
  dock: 1,
  po: 2,
  productionOrder: 3,
  requisition: 4,
  plannedOrder: 5,
  salesOrder: 6,
  forecast: 7,
  reservation: 8,
  dependent: 9,
};

/** The stock/requirements list: current stock, then every receipt and requirement by week, with the running available quantity. */
export function stockRequirements(state: SimState, materialId: string): ReqRow[] {
  const onHand = state.inventory[materialId]?.onHand ?? 0;
  const elements = [
    ...independentRequirements(state, materialId),
    ...dependentRequirements(state, materialId),
    ...firmReceipts(state, materialId),
    ...plannedReceipts(state, materialId),
  ].sort((a, b) => a.week - b.week || ORDER[a.kind] - ORDER[b.kind]);
  let available = onHand;
  const rows: ReqRow[] = [{ week: state.week, kind: 'stock', element: 'Stock', qty: onHand, available: onHand, note: 'Unrestricted stock' }];
  for (const e of elements) {
    available += e.qty;
    rows.push({ ...e, available });
  }
  return rows;
}

// ---------- The MRP run ----------

/** Materials in planning order: finished goods before the parts they use (low-level code). */
function planningSequence(state: SimState, scope: string): Material[] {
  const parents = new Set(state.master.boms.map((b) => b.parentId));
  const all = scope === 'all' ? state.master.materials : [getMaterial(state, scope)];
  return [...all].sort((a, b) => Number(parents.has(b.id)) - Number(parents.has(a.id)));
}

/**
 * Run MRP. Mutates the draft: open planned orders for the planned materials are deleted
 * and created again from today's stock, receipts and requirements. Converted planned orders stay.
 */
export function runMrp(state: SimState, scope: string, events: SimEvent[]): { created: PlannedOrder[]; messages: string[] } {
  const W = state.week;
  const horizon = state.config.mrpHorizonWeeks ?? DEFAULT_MRP_HORIZON;
  const materials = planningSequence(state, scope);
  const ids = new Set(materials.map((m) => m.id));
  state.docs.plannedOrders = state.docs.plannedOrders.filter((p) => p.status !== 'open' || !ids.has(p.materialId));
  const created: PlannedOrder[] = [];
  const messages: string[] = [];

  for (const m of materials) {
    if (!hasView(m, 'mrp')) {
      messages.push(`${m.id}: no MRP view, so the material was not planned.`);
      continue;
    }
    const p = planningOf(m);
    if (p.mrpType === 'ND') {
      messages.push(`${m.id}: MRP type ND, not planned.`);
      continue;
    }
    const kind = procurementKind(state, m.id);
    if (kind === 'purchase' && !sourceVendor(state, m.id)) {
      messages.push(`${m.id}: no vendor sells this material, so MRP cannot plan a purchase.`);
      continue;
    }
    const lead = leadTimeOf(state, m.id);
    const add = (qty: number, week: number, reason: string) => {
      const startWeek = week - lead;
      const plo: PlannedOrder = {
        id: nextId(state, 'pln'),
        materialId: m.id,
        kind,
        qty,
        week,
        startWeek,
        status: 'open',
        reason,
        exception:
          startWeek < W
            ? `Start date in the past: it should have started in week ${startWeek}.`
            : startWeek === W && lead > 0
              ? 'Start now: the lead time leaves no slack.'
              : undefined,
      };
      state.docs.plannedOrders.push(plo);
      created.push(plo);
    };

    if (p.mrpType === 'VB') {
      const position = stockPosition(state, m.id);
      if (position <= p.reorderPoint) {
        const qty = reorderQty(p, position);
        add(qty, W + lead, `Stock position ${position} is at or below the reorder point of ${p.reorderPoint}.`);
      }
      continue;
    }

    // PD: net requirements week by week.
    const rows = stockRequirements(state, m.id);
    let available = rows[0].available;
    for (let week = W; week < W + horizon; week++) {
      const inWeek = rows.slice(1).filter((r) => r.week === week);
      available += inWeek.reduce((s, r) => s + r.qty, 0);
      if (available < p.safetyStock) {
        const shortfall = p.safetyStock - available;
        const qty = lotSize(p, shortfall);
        const why =
          available < 0
            ? `${-available} short in week ${week}${p.safetyStock ? `, plus ${p.safetyStock} safety stock` : ''}.`
            : `Stock would fall to ${available}, below the safety stock of ${p.safetyStock}, in week ${week}.`;
        add(qty, week, why);
        available += qty;
      }
    }
  }

  const n = created.length;
  const late = created.filter((c) => c.exception?.startsWith('Start date')).length;
  state.mrpRuns.push({ week: W, scope, plannedOrders: n, messages });
  events.push({
    week: W,
    kind: late ? 'warning' : 'info',
    text:
      `MRP run for ${scope === 'all' ? 'all materials' : getMaterial(state, scope).name.toLowerCase() + 's'}: ` +
      (n ? `${n} planned order${n === 1 ? '' : 's'} created` : 'no new planned orders needed') +
      (late ? `, ${late} with a start date in the past.` : '.'),
  });
  return { created, messages };
}

// ---------- Automatic reorders (reorder-point planning in a running business) ----------

/** Charge the cost of placing a PO, when the scenario has one. Mutates the draft. */
export function chargeOrderCost(state: SimState, poId: string): void {
  const cost = state.config.orderCostPerPo ?? 0;
  if (cost <= 0) return;
  state.finance.cash -= cost;
  state.finance.ledger.push({ week: state.week, category: 'ordering', amount: -cost, memo: `Cost of placing ${poId}`, ref: poId });
}

/**
 * For every part with a reorder point: when its stock position is at or below it, order from the
 * source vendor. Mutates the draft. Runs at the start of each week when `autoReorder` is on.
 */
export function autoReorder(state: SimState, events: SimEvent[]): void {
  for (const m of state.master.materials) {
    if (m.type !== 'raw' || m.reorderPoint === undefined || !hasView(m, 'mrp') || !hasView(m, 'purchasing')) continue;
    const p = planningOf(m);
    if (p.mrpType === 'ND') continue;
    const position = stockPosition(state, m.id);
    if (position > p.reorderPoint) continue;
    const vendor = sourceVendor(state, m.id);
    if (!vendor) continue;
    const qty = reorderQty(p, position);
    const id = nextId(state, 'po');
    const due = state.week + vendor.leadTimeWeeks;
    state.docs.pos.push({
      id,
      vendorId: vendor.id,
      week: state.week,
      dueWeek: due,
      expectedWeek: due,
      auto: true,
      lines: [{ materialId: m.id, qty, unitPrice: vendor.prices[m.id] }],
      status: 'open',
    });
    chargeOrderCost(state, id);
    events.push({
      week: state.week,
      kind: 'info',
      text: `${m.name}s fell to ${position} (reorder point ${p.reorderPoint}). The system ordered ${qty} from ${vendor.name} on ${id}, due week ${due}.`,
      ref: id,
    });
  }
}

/** Annual holding cost per unit for an EOQ calculation. */
export function holdingCostPerYear(state: SimState, materialId: string): number {
  return round2(getMaterial(state, materialId).standardCost * state.config.holdingRatePerWeek * 52);
}

/** Economic order quantity: sqrt(2 x annual demand x cost per order / annual holding cost per unit). */
export function eoq(annualDemand: number, costPerOrder: number, holdingPerUnitYear: number): number {
  if (annualDemand <= 0 || costPerOrder <= 0 || holdingPerUnitYear <= 0) return 0;
  return Math.sqrt((2 * annualDemand * costPerOrder) / holdingPerUnitYear);
}
