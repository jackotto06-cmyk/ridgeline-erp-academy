import type { Action } from './actions';

// Core data model for the simulated company.
// Master data changes rarely; transactional documents point at master data by id,
// the way a real ERP does.

// ---------- Master data ----------
export type MaterialType = 'raw' | 'finished';

export type Material = {
  id: string;
  name: string;
  type: MaterialType;
  uom: 'ea';
  /** Value used for inventory valuation and cost of goods sold. */
  standardCost: number;
  /** Price charged to customers (finished goods only). */
  salesPrice?: number;
  reorderPoint?: number; // used from Module 4
  safetyStock?: number; // used from Module 4
};

export type PaymentTerms = 'NET15' | 'NET30' | '2/10NET30';

export type Vendor = {
  id: string;
  name: string;
  leadTimeWeeks: number;
  /** 0-1. Chance a shipment arrives in the week it was promised. */
  onTimeRate: number;
  /** 0-1. Share of units that arrive undamaged. */
  qualityRate: number;
  /** 0-1. Chance an invoice bills a higher price than the PO. */
  invoiceErrorRate: number;
  paymentTerms: PaymentTerms;
  /** materialId -> unit price. A vendor only sells what is listed here. */
  prices: Record<string, number>;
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

export type GoodsReceipt = {
  id: string;
  poId: string;
  shipmentId: string;
  week: number;
  lines: { materialId: string; qtyReceived: number; qtyDamaged: number }[];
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
  status: 'open' | 'shipped' | 'cancelled';
  shippedWeek?: number;
  shippedQty?: number;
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
  | 'overpayment';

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
  demand: DemandStream[];
};

export type InventoryRecord = { onHand: number; reserved: number };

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
  /** Cost this week: cost of goods sold + expedite, holding, overhead, late fees, overpayments - discounts. */
  totalCost: number;
  cash: number;
  lostOrders: number;
  /** Parts that ran out and stopped assembly this week (missing on saves from before this field). */
  shortParts?: string[];
};

export type Counters = {
  pr: number;
  po: number;
  shp: number;
  gr: number;
  inv: number;
  so: number;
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
  };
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
  };
};

export type LoggedAction = { week: number; action: Action };

export type StepResult = {
  state: SimState;
  events: SimEvent[];
  /** Set when an action was refused; the state is then unchanged. */
  error?: string;
};
