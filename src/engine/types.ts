import type { Action } from './actions';

// Core data model for the simulated company.
// Master data changes rarely; transactional documents point at master data by id,
// the way a real ERP does.

// ---------- Master data ----------
export type MaterialType = 'raw' | 'finished';

/**
 * How MRP plans a material (the common ERP codes): PD plans from requirements,
 * VB orders when stock falls to the reorder point, ND is not planned at all.
 */
export type MrpType = 'PD' | 'VB' | 'ND';
/** Lot sizing: EX orders exactly the shortfall (lot for lot), FX orders in multiples of a fixed lot size. */
export type LotSizing = 'EX' | 'FX';
/**
 * The parts of a material record each department maintains. A missing key means the view
 * is maintained, so the company's own materials (and older saves) need no views listed.
 */
export type MaterialView = 'purchasing' | 'mrp' | 'accounting' | 'sales';
export const MATERIAL_VIEWS: readonly MaterialView[] = ['purchasing', 'mrp', 'accounting', 'sales'];

export type Material = {
  id: string;
  name: string;
  type: MaterialType;
  uom: 'ea';
  /** Value used for inventory valuation and cost of goods sold. */
  standardCost: number;
  /** Price charged to customers (finished goods only). */
  salesPrice?: number;
  /** MRP view (Module 4). */
  reorderPoint?: number;
  safetyStock?: number;
  mrpType?: MrpType;
  lotSizing?: LotSizing;
  fixedLotSize?: number;
  minLotSize?: number;
  /** Vendor that automatic reorders and MRP lead times use. Missing means the cheapest vendor. */
  preferredVendorId?: string;
  views?: Partial<Record<MaterialView, boolean>>;
  /** Week the material was created in the Workbench (missing for the company's own materials). */
  createdWeek?: number;
};

export type PaymentTerms = 'NET15' | 'NET30' | '2/10NET30';

export type Vendor = {
  id: string;
  name: string;
  leadTimeWeeks: number;
  /**
   * How long the supplier really takes, when that differs from the planned delivery time in
   * the record. Scenarios use it for a stale record: POs are promised on `leadTimeWeeks` but
   * arrive on this. Missing means the record is right.
   */
  actualLeadTimeWeeks?: number;
  /** 0-1. Chance a shipment arrives in the week it was promised. */
  onTimeRate: number;
  /** 0-1. Share of units that arrive undamaged. */
  qualityRate: number;
  /** 0-1. Chance an invoice bills a higher price than the PO. */
  invoiceErrorRate: number;
  paymentTerms: PaymentTerms;
  /** materialId -> unit price. A vendor only sells what is listed here. */
  prices: Record<string, number>;
  /** Week the supplier was created in the Workbench (missing for the company's own vendors). */
  createdWeek?: number;
};

export type Customer = {
  id: string;
  name: string;
  otifTarget: number;
};

export type BomLine = { componentId: string; qty: number };
export type Bom = { parentId: string; lines: BomLine[] };

export type MasterData = {
  materials: Material[];
  vendors: Vendor[];
  customers: Customer[];
  boms: Bom[];
};

// ---------- Transactional documents ----------
export type DocLine = { materialId: string; qty: number; unitPrice: number };

export type PurchaseRequisition = {
  id: string;
  week: number;
  lines: DocLine[];
  note?: string;
  status: 'open' | 'approved' | 'rejected' | 'converted';
  /** Week the material is needed (requisitions MRP created from a planned order). */
  needWeek?: number;
  plannedOrderId?: string;
};

/**
 * MRP's proposal: buy (purchase) or build (production) this quantity so it is available in
 * `week`. Open planned orders are replaced every time MRP runs; converting one makes it firm.
 */
export type PlannedOrder = {
  id: string;
  materialId: string;
  kind: 'purchase' | 'production';
  qty: number;
  /** Week the material must be available. */
  week: number;
  /** Week the order must start: availability week minus lead time. */
  startWeek: number;
  status: 'open' | 'converted';
  /** Requisition created when a purchase planned order was converted. */
  prId?: string;
  /** Why MRP proposed it, in words. */
  reason: string;
  /** MRP exception message, such as a start date in the past. */
  exception?: string;
};

/**
 * A production order (work order): build this many finished goods. Created from scratch or from a
 * production planned order, then released to the shop floor. The shop works on released orders in
 * due-date order, never before their start week, and confirms good units and scrap each week.
 * Components are backflushed: taken out of stock when the units are confirmed, scrap included.
 */
export type ProductionOrder = {
  id: string;
  materialId: string;
  /** Units to start. Scrap comes out of this, so the good yield can end up lower. */
  qty: number;
  /** Week the order was created. */
  week: number;
  /** The shop does not start the order before this week (basic start date). */
  startWeek: number;
  /** Week the units should be finished (basic finish date). */
  dueWeek: number;
  /** created = planned but not on the shop floor; released = the shop may build it; completed = every unit started. */
  status: 'created' | 'released' | 'completed' | 'cancelled';
  releasedWeek?: number;
  /** Good units confirmed so far. */
  qtyGood: number;
  /** Units that failed final inspection. */
  qtyScrap: number;
  /** One per week the shop worked on the order. */
  confirmations: { week: number; good: number; scrap: number }[];
  plannedOrderId?: string;
  completedWeek?: number;
};

export type MrpRun = {
  week: number;
  /** A material id, or 'all' for a total planning run. */
  scope: string;
  plannedOrders: number;
  messages: string[];
};

export type PurchaseOrder = {
  id: string;
  prId?: string;
  vendorId: string;
  week: number;
  /** Week the vendor promised delivery. */
  dueWeek: number;
  /** Week the shipment is currently expected (moves if the vendor is late). */
  expectedWeek: number;
  /** When true the arrival week is fixed (expedited or scripted by a scenario). */
  lockedArrival?: boolean;
  /** Set once the vendor's on-time roll has been made, so a PO is late at most once. */
  delayRolled?: boolean;
  expedited?: boolean;
  /** Created by the system when stock fell to the reorder point. */
  auto?: boolean;
  lines: DocLine[];
  status: 'open' | 'shipped' | 'received' | 'closed' | 'cancelled';
};

/** A delivery sitting at the receiving dock, waiting for a goods receipt. */
export type InboundShipment = {
  id: string;
  poId: string;
  vendorId: string;
  week: number;
  lines: { materialId: string; qtyShipped: number; qtyDamaged: number }[];
  received: boolean;
};

/** Where stock sits. Only unrestricted stock can be used in production or shipped to customers. */
export type StockType = 'unrestricted' | 'quality' | 'blocked';

export type GoodsReceipt = {
  id: string;
  poId: string;
  shipmentId: string;
  week: number;
  lines: { materialId: string; qtyReceived: number; qtyDamaged: number }[];
  /** Stock type the good units were posted to. Missing means unrestricted (older saves). */
  stockType?: StockType;
};

/**
 * A goods movement between stock types, or out of stock (scrap).
 * Movement types follow the common ERP numbering: 321 quality to unrestricted,
 * 350 quality to blocked, 343 blocked to unrestricted, 344 unrestricted to blocked,
 * 349 blocked to quality, 553 scrap from quality, 555 scrap from blocked, 551 scrap from unrestricted.
 */
export type StockMovement = {
  id: string;
  week: number;
  materialId: string;
  qty: number;
  movementType: string;
  from: StockType;
  /** Missing for scrap. */
  to?: StockType;
};

export type MatchStatus =
  | 'awaiting_receipt'
  | 'matched'
  | 'price_variance'
  | 'qty_variance'
  | 'disputed';

export type VendorInvoice = {
  id: string;
  poId: string;
  vendorId: string;
  week: number;
  dueWeek: number;
  /** Paying on or before this week earns the early-payment discount, if any. */
  discountWeek?: number;
  discountRate?: number;
  lines: DocLine[];
  total: number;
  matchStatus: MatchStatus;
  matchNotes: string[];
  paid: boolean;
  paidWeek?: number;
  lateFeeCharged?: boolean;
  /** Week the invoice was disputed; the vendor corrects it the following week. */
  disputedWeek?: number;
  /**
   * False while the paper invoice sits in accounts payable waiting to be entered
   * (only when `manualInvoiceEntry` is on). Missing means posted, so older saves still work.
   */
  posted?: boolean;
};

export type SalesOrder = {
  id: string;
  customerId: string;
  week: number;
  requestedWeek: number;
  lines: DocLine[];
  /** shipped = every unit has left the building. */
  status: 'open' | 'shipped' | 'cancelled';
  /** Week the last unit shipped (for OTIF: on time means this week is on or before the requested week). */
  shippedWeek?: number;
  shippedQty?: number;
  /** Each partial or full shipment, so fill rate can count units that left on time. Missing on older saves. */
  shipments?: { week: number; qty: number }[];
  /** Units the availability check confirmed when the order was entered (Workbench orders only). */
  confirmedQty?: number;
};

/** Outbound delivery: picks stock for a sales order, then goods issue takes it out of the warehouse. */
export type OutboundDelivery = {
  id: string;
  soId: string;
  customerId: string;
  week: number;
  lines: { materialId: string; qty: number }[];
  goodsIssued: boolean;
  giWeek?: number;
  /** What the customer signed for on the proof of delivery. Missing until the customer confirms receipt. */
  pod?: { week: number; lines: { materialId: string; qtyReceived: number; qtyDamaged: number }[] };
};

/** A customer billing document: an invoice for a delivery, or a credit memo for an approved claim. */
export type CustomerBill = {
  id: string;
  kind: 'invoice' | 'credit_memo';
  soId: string;
  deliveryId?: string;
  claimId?: string;
  customerId: string;
  week: number;
  dueWeek: number;
  lines: DocLine[];
  total: number;
  /** For invoices: the customer paid. For credit memos: settled against an invoice or refunded. */
  cleared: boolean;
  clearedWeek?: number;
};

export type ClaimReason = 'short' | 'damaged' | 'over';

/**
 * A customer complaint about a delivery (over, short or damaged). Approving it creates a
 * credit memo request for the approved quantity; billing it creates the credit memo.
 */
export type CustomerClaim = {
  id: string;
  soId: string;
  deliveryId?: string;
  customerId: string;
  week: number;
  reason: ClaimReason;
  materialId: string;
  /** Units the customer says were short, damaged or extra. */
  claimedQty: number;
  /** The customer's own words. */
  text?: string;
  status: 'open' | 'approved' | 'rejected' | 'credited';
  approvedQty?: number;
  creditMemoId?: string;
};

// ---------- Finance ----------
export type LedgerCategory =
  | 'sales'
  | 'purchase'
  | 'discount'
  | 'expedite'
  | 'holding'
  | 'overhead'
  | 'late_fee'
  | 'overpayment'
  | 'scrap'
  | 'refund'
  | 'ordering'
  | 'overtime';

export type LedgerEntry = {
  week: number;
  category: LedgerCategory;
  /** Positive = cash in, negative = cash out or cost. */
  amount: number;
  memo: string;
  ref?: string;
};

// ---------- Simulation ----------
export type DemandStream = {
  materialId: string;
  customerIds: string[];
  /** Average units ordered per week. */
  meanPerWeek: number;
  /** Week-to-week variation, as a share of the mean (0.2 = +/-20%). */
  variability: number;
  /** Units per order, roughly. Demand is split into orders of this size. */
  orderSize: number;
};

export type SimConfig = {
  /** Weekly holding cost as a share of inventory value. */
  holdingRatePerWeek: number;
  weeklyOverhead: number;
  /** Expedite fee as a share of the PO value. */
  expediteFeeRate: number;
  /** Allowed price difference before an invoice is flagged (0.02 = 2%). */
  priceTolerance: number;
  /** Late fee as a share of the invoice, charged once when an invoice goes past due. */
  lateFeeRate: number;
  /** Units the shop can assemble per week. */
  assemblyCapacity: number;
  /** Finished goods the shop tries to keep on hand beyond open orders. */
  finishedGoodsTarget: number;
  /** Weeks between a customer placing an order and wanting it. */
  customerLeadWeeks: number;
  /** Open orders this many weeks past their requested week are cancelled. */
  cancelAfterWeeksLate: number;
  /** Post goods receipts automatically when shipments arrive. */
  autoReceive: boolean;
  /** Vendor invoices arrive unposted and must be entered by accounts payable (Workbench labs). */
  manualInvoiceEntry?: boolean;
  /**
   * Customer orders do not ship by themselves: someone has to create the delivery, post goods issue
   * and bill the customer (Workbench labs). Off means the warehouse ships due orders automatically.
   */
  manualOrderToCash?: boolean;
  /** Automatic shipping only: ship what is available when an order cannot ship in full. */
  partialShipments?: boolean;
  /** Automatic shipping only: this customer's due orders ship first. */
  priorityCustomerId?: string;
  /** Weeks between billing and the customer paying (manual order-to-cash). */
  customerPaymentWeeks: number;
  demand: DemandStream[];
  /** Planned independent requirements (a sales forecast) per finished good and week. MRP uses them. */
  forecast?: { materialId: string; week: number; qty: number }[];
  /** Weeks MRP looks ahead. */
  mrpHorizonWeeks?: number;
  /** Each week the system orders any part whose stock position is at or below its reorder point. */
  autoReorder?: boolean;
  /** Accounts payable pays matched invoices on their due week (planning rounds). */
  autoPayInvoices?: boolean;
  /** Cost of placing one purchase order: paperwork, receiving and freight. */
  orderCostPerPo?: number;
  /**
   * Module 5: the shop builds only against released production orders, instead of assembling
   * whatever open orders need. Off means the old automatic assembly.
   */
  productionOrders?: boolean;
  /** Share of units started that fail final inspection and are scrapped (production orders only). */
  scrapRate?: number;
  /** Most extra units a week overtime can add on top of assemblyCapacity. */
  overtimeCapacity?: number;
  /** Extra units of overtime planned for each week until changed. */
  overtimeUnits?: number;
  /** Cost of each unit built on overtime (wages at time and a half). */
  overtimeCostPerUnit?: number;
};

/**
 * onHand is unrestricted stock; reserved is the part of it already picked for deliveries.
 * quality and blocked stock cannot be used until moved to unrestricted (missing = 0 on older saves).
 */
export type InventoryRecord = { onHand: number; reserved: number; quality?: number; blocked?: number };

export type SimEventKind = 'info' | 'good' | 'warning' | 'bad';

export type SimEvent = {
  week: number;
  kind: SimEventKind;
  text: string;
  ref?: string;
};

export type WeeklyKpis = {
  week: number;
  /** Share of orders due this week that shipped on time and in full. null if none were due. */
  otif: number | null;
  ordersDue: number;
  ordersOnTimeInFull: number;
  unitsDue: number;
  unitsShippedOnTime: number;
  /** Units shipped / units due this week. null if none were due. */
  fillRate: number | null;
  inventoryValue: number;
  /** Annualized: (cost of goods sold this week x 52) / inventory value. */
  inventoryTurns: number;
  revenue: number;
  /** Cost this week: cost of goods sold + expedite, holding, ordering, overhead, late fees, overpayments - discounts. */
  totalCost: number;
  cash: number;
  lostOrders: number;
  /** Parts that ran out and stopped assembly this week (missing on saves from before this field). */
  shortParts?: string[];
  /** The shop floor this week, when it runs on production orders (Module 5). */
  production?: ProductionWeek;
};

export type ProductionWeek = {
  /** Units started: good plus scrap. */
  started: number;
  good: number;
  scrap: number;
  /** Regular capacity plus the overtime planned for the week. */
  capacity: number;
  /** Units built on overtime. */
  overtime: number;
  /** Units still to build on released orders due this week or earlier, after the week's work. */
  behind: number;
};

export type Counters = {
  pr: number;
  po: number;
  shp: number;
  gr: number;
  inv: number;
  so: number;
  dlv: number;
  bil: number;
  clm: number;
  mvt: number;
  pln: number;
  bp: number;
  prd: number;
};

/** Separate random streams so a supply decision never changes customer demand. */
export type RngState = { demand: number; supply: number };

export type SimState = {
  week: number;
  rng: RngState;
  master: MasterData;
  config: SimConfig;
  inventory: Record<string, InventoryRecord>;
  docs: {
    prs: PurchaseRequisition[];
    pos: PurchaseOrder[];
    shipments: InboundShipment[];
    receipts: GoodsReceipt[];
    invoices: VendorInvoice[];
    salesOrders: SalesOrder[];
    /** Order-to-cash and stock documents. Saves from before Module 3 lack them; upgradeState adds them. */
    deliveries: OutboundDelivery[];
    bills: CustomerBill[];
    claims: CustomerClaim[];
    movements: StockMovement[];
    /** MRP planned orders. Saves from before Module 4 lack them; upgradeState adds them. */
    plannedOrders: PlannedOrder[];
    /** Production orders (Module 5). Older saves lack them; upgradeState adds them. */
    productionOrders: ProductionOrder[];
  };
  /** Every MRP run, newest last. */
  mrpRuns: MrpRun[];
  finance: { cash: number; ledger: LedgerEntry[] };
  counters: Counters;
  events: SimEvent[];
  kpiHistory: WeeklyKpis[];
  /** Running tallies used for scoring good process habits. */
  /** Every accepted player action with the week it was made, so a run can be replayed. */
  actionLog?: LoggedAction[];
  audit: {
    posWithoutRequisition: number;
    invoicesPaidUnmatched: number;
    invoicesPastDue: number;
    discountsTaken: number;
    /** Claim units credited beyond what the proof of delivery supports. */
    creditsWithoutProof: number;
    /** Claims rejected although the proof of delivery backs them. */
    validClaimsRejected: number;
  };
};

export type LoggedAction = { week: number; action: Action };

export type StepResult = {
  state: SimState;
  events: SimEvent[];
  /** Set when an action was refused; the state is then unchanged. */
  error?: string;
};
