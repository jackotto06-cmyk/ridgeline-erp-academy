import type {
  ClaimReason,
  Counters,
  MasterData,
  Material,
  MaterialView,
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
  customerPaymentWeeks: 2,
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
  /** Changes to the company's materials for this scenario (planning settings, missing views). */
  materialOverrides?: Record<string, Partial<Omit<Material, 'id'>>>;
  /** Materials that exist only in this scenario. */
  extraMaterials?: Material[];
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
  /** Production orders already on the books (Module 5). Weeks count from the start week. */
  openProductionOrders?: {
    materialId: string;
    qty: number;
    startInWeeks: number;
    dueInWeeks: number;
    released?: boolean;
  }[];
  /** Stock already sitting in quality inspection or blocked, per material. */
  qualityStock?: Record<string, number>;
  blockedStock?: Record<string, number>;
  /**
   * Orders that already shipped and were billed before the scenario starts, with what the customer
   * signed for on the proof of delivery and, optionally, the complaint they sent about it.
   */
  pastDeliveries?: {
    customerId: string;
    materialId: string;
    qty: number;
    /** Weeks before the start week that the goods left. */
    shippedWeeksAgo: number;
    pod?: { received: number; damaged: number };
    /** Whether the customer has already paid the invoice. */
    paid?: boolean;
    claim?: { reason: ClaimReason; qty: number; text?: string };
  }[];
};

const EMPTY_COUNTERS: Counters = { pr: 1000, po: 4500, shp: 700, gr: 5000, inv: 8800, so: 2000, dlv: 3000, bil: 6000, clm: 400, mvt: 7000, pln: 1000, bp: 100000, prd: 60000 };

export function createInitialState(master: MasterData, scenario: ScenarioSpec): SimState {
  const week = scenario.startWeek ?? 1;
  const vendors = master.vendors.map((v) => ({ ...v, ...(scenario.vendorOverrides?.[v.id] ?? {}) }));
  const materials = [
    ...master.materials.map((m) => ({ ...m, ...(scenario.materialOverrides?.[m.id] ?? {}) })),
    ...(scenario.extraMaterials ?? []),
  ];

  const inventory: SimState['inventory'] = {};
  for (const m of materials) {
    inventory[m.id] = {
      onHand: scenario.inventory[m.id] ?? 0,
      reserved: 0,
      quality: scenario.qualityStock?.[m.id] ?? 0,
      blocked: scenario.blockedStock?.[m.id] ?? 0,
    };
  }

  const state: SimState = {
    week,
    rng: { demand: scenario.seed, supply: scenario.seed * 31 + 7 },
    master: { ...master, vendors, materials },
    config: { ...DEFAULT_CONFIG, ...(scenario.config ?? {}) },
    inventory,
    docs: { prs: [], pos: [], shipments: [], receipts: [], invoices: [], salesOrders: [], deliveries: [], bills: [], claims: [], movements: [], plannedOrders: [], productionOrders: [] },
    mrpRuns: [],
    finance: { cash: scenario.cash, ledger: [] },
    counters: { ...EMPTY_COUNTERS },
    events: [],
    kpiHistory: [],
    actionLog: [],
    audit: { posWithoutRequisition: 0, invoicesPaidUnmatched: 0, invoicesPastDue: 0, discountsTaken: 0, creditsWithoutProof: 0, validClaimsRejected: 0 },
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

  for (const po of scenario.openProductionOrders ?? []) {
    getMaterial(state, po.materialId);
    state.docs.productionOrders.push({
      id: nextId(state, 'prd'),
      materialId: po.materialId,
      qty: po.qty,
      week: week - 1,
      startWeek: week + po.startInWeeks,
      dueWeek: week + po.dueInWeeks,
      status: po.released ? 'released' : 'created',
      ...(po.released ? { releasedWeek: week - 1 } : {}),
      qtyGood: 0,
      qtyScrap: 0,
      confirmations: [],
    });
  }

  for (const past of scenario.pastDeliveries ?? []) {
    const material = getMaterial(state, past.materialId);
    const shipWeek = week - past.shippedWeeksAgo;
    const unitPrice = material.salesPrice ?? 0;
    const soId = nextId(state, 'so');
    state.docs.salesOrders.push({
      id: soId,
      customerId: past.customerId,
      week: shipWeek - 1,
      requestedWeek: shipWeek,
      lines: [{ materialId: past.materialId, qty: past.qty, unitPrice }],
      status: 'shipped',
      shippedWeek: shipWeek,
      shippedQty: past.qty,
      shipments: [{ week: shipWeek, qty: past.qty }],
    });
    const deliveryId = nextId(state, 'dlv');
    const received = past.pod?.received ?? past.qty;
    state.docs.deliveries.push({
      id: deliveryId,
      soId,
      customerId: past.customerId,
      week: shipWeek,
      lines: [{ materialId: past.materialId, qty: past.qty }],
      goodsIssued: true,
      giWeek: shipWeek,
      pod: { week: shipWeek + 1, lines: [{ materialId: past.materialId, qtyReceived: received, qtyDamaged: past.pod?.damaged ?? 0 }] },
    });
    const lines = [{ materialId: past.materialId, qty: past.qty, unitPrice }];
    state.docs.bills.push({
      id: nextId(state, 'bil'),
      kind: 'invoice',
      soId,
      deliveryId,
      customerId: past.customerId,
      week: shipWeek,
      dueWeek: shipWeek + state.config.customerPaymentWeeks,
      lines,
      total: lineTotal(lines),
      cleared: !!past.paid,
      clearedWeek: past.paid ? shipWeek + 1 : undefined,
    });
    if (past.claim) {
      state.docs.claims.push({
        id: nextId(state, 'clm'),
        soId,
        deliveryId,
        customerId: past.customerId,
        week: week - 1,
        reason: past.claim.reason,
        materialId: past.materialId,
        claimedQty: past.claim.qty,
        text: past.claim.text,
        status: 'open',
      });
    }
  }

  return state;
}

/**
 * Bring a state saved by an older version up to date: Module 3 added order-to-cash
 * documents, stock types and two audit tallies; Module 4 added planned orders and MRP runs;
 * Module 5 added production orders.
 * Safe to call on any state; returns the same object.
 */
export function upgradeState(state: SimState): SimState {
  const d = state.docs as Partial<SimState['docs']> & SimState['docs'];
  d.deliveries ??= [];
  d.bills ??= [];
  d.claims ??= [];
  d.movements ??= [];
  d.plannedOrders ??= [];
  d.productionOrders ??= [];
  (state as Partial<SimState> & SimState).mrpRuns ??= [];
  const c = state.counters as Partial<Counters> & Counters;
  c.dlv ??= EMPTY_COUNTERS.dlv;
  c.bil ??= EMPTY_COUNTERS.bil;
  c.clm ??= EMPTY_COUNTERS.clm;
  c.mvt ??= EMPTY_COUNTERS.mvt;
  c.pln ??= EMPTY_COUNTERS.pln;
  c.bp ??= EMPTY_COUNTERS.bp;
  c.prd ??= EMPTY_COUNTERS.prd;
  state.audit.creditsWithoutProof ??= 0;
  state.audit.validClaimsRejected ??= 0;
  state.config.customerPaymentWeeks ??= DEFAULT_CONFIG.customerPaymentWeeks;
  for (const rec of Object.values(state.inventory)) {
    rec.quality ??= 0;
    rec.blocked ??= 0;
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
  dlv: 'DLV',
  bil: 'BIL',
  clm: 'CLM',
  mvt: 'MVT',
  pln: 'PLO',
  bp: 'V',
  prd: 'PRD',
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

/** Whether a department has maintained its view of the material. Missing views count as maintained. */
export function hasView(material: Material, view: MaterialView): boolean {
  return material.views?.[view] !== false;
}

export function getVendor(state: SimState, id: string): Vendor {
  const v = state.master.vendors.find((x) => x.id === id);
  if (!v) throw new Error(`Unknown vendor ${id}`);
  return v;
}

/** Every unit the company owns, whatever its stock type. */
export function totalStock(state: SimState, materialId: string): number {
  const r = state.inventory[materialId];
  return r ? r.onHand + (r.quality ?? 0) + (r.blocked ?? 0) : 0;
}

export function inventoryValue(state: SimState): number {
  return state.master.materials.reduce((sum, m) => sum + totalStock(state, m.id) * m.standardCost, 0);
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
