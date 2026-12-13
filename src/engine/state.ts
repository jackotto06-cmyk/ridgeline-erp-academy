import type {
  Counters,
  MasterData,
  Material,
  SimConfig,
  SimState,
  Vendor,
} from './types';

export const DEFAULT_CONFIG: SimConfig = {
  holdingRatePerWeek: 0.005,
  weeklyOverhead: 1500,
  expediteFeeRate: 0.3,
  priceTolerance: 0.02,
  lateFeeRate: 0.015,
  assemblyCapacity: 30,
  finishedGoodsTarget: 5,
  customerLeadWeeks: 1,
  cancelAfterWeeksLate: 2,
  autoReceive: false,
  demand: [],
};

/** Starting point for an activity: a snapshot layered on the company's master data. */
export type ScenarioSpec = {
  id: string;
  title?: string;
  seed: number;
  startWeek?: number;
  cash: number;
  config?: Partial<SimConfig>;
  inventory: Record<string, number>;
  vendorOverrides?: Record<string, Partial<Omit<Vendor, 'id'>>>;
  openPurchaseOrders?: {
    id?: string;
    vendorId: string;
    lines: { materialId: string; qty: number }[];
    /** Weeks from the start week until the vendor's promised delivery. */
    dueInWeeks: number;
    /** Fix the arrival week instead of rolling the vendor's on-time rate. */
    lockedArrival?: boolean;
    /** Weeks from the start week until it actually arrives (defaults to dueInWeeks). */
    arrivesInWeeks?: number;
  }[];
  openSalesOrders?: {
    customerId: string;
    materialId: string;
    qty: number;
    requestedInWeeks: number;
  }[];
};

const EMPTY_COUNTERS: Counters = { pr: 1000, po: 4500, shp: 700, gr: 5000, inv: 8800, so: 2000 };

export function createInitialState(master: MasterData, scenario: ScenarioSpec): SimState {
  const week = scenario.startWeek ?? 1;
  const vendors = master.vendors.map((v) => ({ ...v, ...(scenario.vendorOverrides?.[v.id] ?? {}) }));

  const inventory: SimState['inventory'] = {};
  for (const m of master.materials) {
    inventory[m.id] = { onHand: scenario.inventory[m.id] ?? 0, reserved: 0 };
  }

  const state: SimState = {
    week,
    rng: { demand: scenario.seed, supply: scenario.seed * 31 + 7 },
    master: { ...master, vendors },
    config: { ...DEFAULT_CONFIG, ...(scenario.config ?? {}) },
    inventory,
    docs: { prs: [], pos: [], shipments: [], receipts: [], invoices: [], salesOrders: [] },
    finance: { cash: scenario.cash, ledger: [] },
    counters: { ...EMPTY_COUNTERS },
    events: [],
    kpiHistory: [],
    actionLog: [],
    audit: { posWithoutRequisition: 0, invoicesPaidUnmatched: 0, invoicesPastDue: 0, discountsTaken: 0 },
  };

  for (const po of scenario.openPurchaseOrders ?? []) {
    const vendor = getVendor(state, po.vendorId);
    const id = po.id ?? nextId(state, 'po');
    state.docs.pos.push({
      id,
      vendorId: po.vendorId,
      week: week - 1,
      dueWeek: week + po.dueInWeeks,
      expectedWeek: week + (po.arrivesInWeeks ?? po.dueInWeeks),
      lockedArrival: po.lockedArrival,
      lines: po.lines.map((l) => ({
        materialId: l.materialId,
        qty: l.qty,
        unitPrice: vendor.prices[l.materialId] ?? getMaterial(state, l.materialId).standardCost,
      })),
      status: 'open',
    });
  }

  for (const so of scenario.openSalesOrders ?? []) {
    const material = getMaterial(state, so.materialId);
    state.docs.salesOrders.push({
      id: nextId(state, 'so'),
      customerId: so.customerId,
      week: week - 1,
      requestedWeek: week + so.requestedInWeeks,
      lines: [{ materialId: so.materialId, qty: so.qty, unitPrice: material.salesPrice ?? 0 }],
      status: 'open',
    });
  }

  return state;
}

const PREFIX: Record<keyof Counters, string> = {
  pr: 'PR',
  po: 'PO',
  shp: 'SHP',
  gr: 'GR',
  inv: 'INV',
  so: 'SO',
};

/** Mutates the counters of a draft state and returns the next document id. */
export function nextId(state: SimState, kind: keyof Counters): string {
  state.counters[kind] += 1;
  return `${PREFIX[kind]}-${state.counters[kind]}`;
}

export function getMaterial(state: SimState, id: string): Material {
  const m = state.master.materials.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown material ${id}`);
  return m;
}

export function getVendor(state: SimState, id: string): Vendor {
  const v = state.master.vendors.find((x) => x.id === id);
  if (!v) throw new Error(`Unknown vendor ${id}`);
  return v;
}

export function inventoryValue(state: SimState): number {
  return state.master.materials.reduce(
    (sum, m) => sum + (state.inventory[m.id]?.onHand ?? 0) * m.standardCost,
    0,
  );
}

/** Units on open POs that have not yet been received, per material. */
export function onOrder(state: SimState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const po of state.docs.pos) {
    if (po.status !== 'open' && po.status !== 'shipped') continue;
    const shipment = state.docs.shipments.find((s) => s.poId === po.id && !s.received);
    if (po.status === 'shipped' && !shipment) continue;
    for (const l of po.lines) out[l.materialId] = (out[l.materialId] ?? 0) + l.qty;
  }
  return out;
}

export function lineTotal(lines: { qty: number; unitPrice: number }[]): number {
  return round2(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clone<T>(value: T): T {
  return structuredClone(value);
}
