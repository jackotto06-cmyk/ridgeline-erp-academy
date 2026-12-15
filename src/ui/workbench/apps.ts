import type { SimState } from '../../engine';

export type AppId =
  | 'pr-create'
  | 'pr-release'
  | 'po-create'
  | 'po-list'
  | 'gr-post'
  | 'stock'
  | 'stock-move'
  | 'inv-post'
  | 'inv-blocked'
  | 'pay-run'
  | 'doc-flow'
  | 'so-create'
  | 'so-list'
  | 'dlv-create'
  | 'dlv-gi'
  | 'claims'
  | 'bill-create'
  | 'ar'
  | 'mrp-run'
  | 'mrp-list'
  | 'bom'
  | 'prod-create'
  | 'prod-list'
  | 'capacity'
  | 'mat-create'
  | 'mat-change'
  | 'bp';

export type WbApp = {
  id: AppId;
  /** Ridgeline's own transaction code. */
  code: string;
  /** The matching SAP transaction, shown as a reference and accepted in the command field. */
  sap: string;
  title: string;
  subtitle: string;
  group: string;
  /** A live count shown on the tile. */
  count?: (s: SimState) => number;
  alert?: boolean;
};

const unpaidPosted = (s: SimState) => s.docs.invoices.filter((i) => !i.paid && i.posted !== false);

export const APPS: WbApp[] = [
  {
    id: 'pr-create',
    code: 'PR-CREATE',
    sap: 'ME51N',
    title: 'Create Purchase Requisition',
    subtitle: 'Request materials',
    group: 'Purchasing',
  },
  {
    id: 'pr-release',
    code: 'PR-RELEASE',
    sap: 'ME54N',
    title: 'Release Requisitions',
    subtitle: 'Waiting for approval',
    group: 'Purchasing',
    count: (s) => s.docs.prs.filter((p) => p.status === 'open').length,
  },
  {
    id: 'po-create',
    code: 'PO-CREATE',
    sap: 'ME21N',
    title: 'Create Purchase Order',
    subtitle: 'Order from a supplier',
    group: 'Purchasing',
  },
  {
    id: 'po-list',
    code: 'PO-LIST',
    sap: 'ME2N',
    title: 'Manage Purchase Orders',
    subtitle: 'Open orders',
    group: 'Purchasing',
    count: (s) => s.docs.pos.filter((p) => p.status === 'open' || p.status === 'shipped' || p.status === 'received').length,
  },
  {
    id: 'gr-post',
    code: 'GR-POST',
    sap: 'MIGO',
    title: 'Post Goods Receipt',
    subtitle: 'Deliveries on the dock',
    group: 'Inventory',
    count: (s) => s.docs.shipments.filter((x) => !x.received).length,
  },
  {
    id: 'stock',
    code: 'STOCK',
    sap: 'MMBE',
    title: 'Stock Overview',
    subtitle: 'Wheel sets on hand',
    group: 'Inventory',
    count: (s) => s.inventory['WHL-SET']?.onHand ?? 0,
  },
  {
    id: 'stock-move',
    code: 'STOCK-MOVE',
    sap: 'MIGO (transfer)',
    title: 'Transfer Stock',
    subtitle: 'In quality inspection',
    group: 'Inventory',
    count: (s) => Object.values(s.inventory).reduce((n, r) => n + (r.quality ?? 0), 0),
  },
  {
    id: 'inv-post',
    code: 'INV-POST',
    sap: 'MIRO',
    title: 'Create Supplier Invoice',
    subtitle: 'Incoming invoices',
    group: 'Accounts payable',
    count: (s) => s.docs.invoices.filter((i) => i.posted === false).length,
  },
  {
    id: 'inv-blocked',
    code: 'INV-BLOCKED',
    sap: 'MRBR',
    title: 'Blocked Invoices',
    subtitle: 'Need a decision',
    group: 'Accounts payable',
    count: (s) => unpaidPosted(s).filter((i) => i.matchStatus === 'price_variance' || i.matchStatus === 'qty_variance').length,
    alert: true,
  },
  {
    id: 'pay-run',
    code: 'PAY-RUN',
    sap: 'F110',
    title: 'Pay Invoices',
    subtitle: 'Ready to pay',
    group: 'Accounts payable',
    count: (s) => unpaidPosted(s).filter((i) => i.matchStatus === 'matched').length,
  },
  {
    id: 'doc-flow',
    code: 'DOC-FLOW',
    sap: 'Related documents',
    title: 'Document Flow',
    subtitle: 'Trace an order',
    group: 'Accounts payable',
  },
  {
    id: 'so-create',
    code: 'SO-CREATE',
    sap: 'VA01',
    title: 'Create Sales Order',
    subtitle: 'Take a customer order',
    group: 'Sales',
  },
  {
    id: 'so-list',
    code: 'SO-LIST',
    sap: 'VA05',
    title: 'Sales Orders',
    subtitle: 'Open orders',
    group: 'Sales',
    count: (s) => s.docs.salesOrders.filter((o) => o.status === 'open').length,
  },
  {
    id: 'dlv-create',
    code: 'DLV-CREATE',
    sap: 'VL01N',
    title: 'Create Outbound Delivery',
    subtitle: 'Pick an order',
    group: 'Shipping',
  },
  {
    id: 'dlv-gi',
    code: 'DLV-GI',
    sap: 'VL02N',
    title: 'Post Goods Issue',
    subtitle: 'Picked, not shipped',
    group: 'Shipping',
    count: (s) => s.docs.deliveries.filter((d) => !d.goodsIssued).length,
  },
  {
    id: 'claims',
    code: 'CLAIMS',
    sap: 'VA01 (credit request)',
    title: 'Customer Claims',
    subtitle: 'Over, short and damaged',
    group: 'Shipping',
    count: (s) => s.docs.claims.filter((c) => c.status === 'open').length,
    alert: true,
  },
  {
    id: 'bill-create',
    code: 'BILL-CREATE',
    sap: 'VF01',
    title: 'Create Billing Document',
    subtitle: 'Invoices and credit memos',
    group: 'Billing',
    count: (s) =>
      s.docs.deliveries.filter((d) => d.goodsIssued && !s.docs.bills.some((b) => b.kind === 'invoice' && b.deliveryId === d.id)).length +
      s.docs.claims.filter((c) => c.status === 'approved').length,
  },
  {
    id: 'ar',
    code: 'AR-ITEMS',
    sap: 'FBL5N',
    title: 'Customer Open Items',
    subtitle: 'Waiting for payment',
    group: 'Billing',
    count: (s) => s.docs.bills.filter((b) => b.kind === 'invoice' && !b.cleared).length,
  },
  {
    id: 'mrp-run',
    code: 'MRP-RUN',
    sap: 'MD01N',
    title: 'Run MRP',
    subtitle: 'Planned orders open',
    group: 'Planning',
    count: (s) => s.docs.plannedOrders.filter((p) => p.status === 'open').length,
  },
  {
    id: 'mrp-list',
    code: 'MRP-LIST',
    sap: 'MD04',
    title: 'Stock/Requirements List',
    subtitle: 'Exception messages',
    group: 'Planning',
    count: (s) => s.docs.plannedOrders.filter((p) => p.status === 'open' && p.exception).length,
    alert: true,
  },
  {
    id: 'bom',
    code: 'BOM-DISPLAY',
    sap: 'CS03',
    title: 'Display Bill of Materials',
    subtitle: 'What a bike is made of',
    group: 'Planning',
  },
  {
    id: 'prod-create',
    code: 'PROD-CREATE',
    sap: 'CO01',
    title: 'Create Production Order',
    subtitle: 'Build finished goods',
    group: 'Production',
  },
  {
    id: 'prod-list',
    code: 'PROD-LIST',
    sap: 'COOIS',
    title: 'Manage Production Orders',
    subtitle: 'Waiting for release',
    group: 'Production',
    count: (s) => (s.docs.productionOrders ?? []).filter((p) => p.status === 'created').length,
    alert: true,
  },
  {
    id: 'capacity',
    code: 'CAPACITY',
    sap: 'CM01',
    title: 'Capacity Load',
    subtitle: 'Assembly line by week',
    group: 'Production',
  },
  {
    id: 'mat-create',
    code: 'MAT-CREATE',
    sap: 'MM01',
    title: 'Create Material',
    subtitle: 'New material record',
    group: 'Master data',
  },
  {
    id: 'mat-change',
    code: 'MAT-CHANGE',
    sap: 'MM02',
    title: 'Change Material',
    subtitle: 'Views and planning data',
    group: 'Master data',
    count: (s) => s.master.materials.length,
  },
  {
    id: 'bp',
    code: 'BP',
    sap: 'BP',
    title: 'Maintain Business Partner',
    subtitle: 'Suppliers',
    group: 'Master data',
    count: (s) => s.master.vendors.length,
  },
];

export function findApp(input: string): WbApp | undefined {
  const c = input.trim().toUpperCase().replace(/^\/N/, '');
  if (!c) return undefined;
  return APPS.find((a) => a.code === c || a.sap.toUpperCase() === c) ?? SAP_ALIASES[c];
}

/** Other real SAP codes that lead to the same screens. */
const SAP_ALIASES: Record<string, WbApp | undefined> = {
  VL02: APPS.find((a) => a.id === 'dlv-gi'),
  VF04: APPS.find((a) => a.id === 'bill-create'),
  VA02: APPS.find((a) => a.id === 'so-list'),
  VA03: APPS.find((a) => a.id === 'so-list'),
  VLPOD: APPS.find((a) => a.id === 'claims'),
  MB1B: APPS.find((a) => a.id === 'stock-move'),
  MIGO_TR: APPS.find((a) => a.id === 'stock-move'),
  MD01: APPS.find((a) => a.id === 'mrp-run'),
  MD02: APPS.find((a) => a.id === 'mrp-run'),
  MD03: APPS.find((a) => a.id === 'mrp-run'),
  MD05: APPS.find((a) => a.id === 'mrp-list'),
  MD06: APPS.find((a) => a.id === 'mrp-list'),
  CS02: APPS.find((a) => a.id === 'bom'),
  CO02: APPS.find((a) => a.id === 'prod-list'),
  CO03: APPS.find((a) => a.id === 'prod-list'),
  CO05N: APPS.find((a) => a.id === 'prod-list'),
  CO11N: APPS.find((a) => a.id === 'prod-list'),
  CM21: APPS.find((a) => a.id === 'capacity'),
  CM07: APPS.find((a) => a.id === 'capacity'),
  MM03: APPS.find((a) => a.id === 'mat-change'),
  XK01: APPS.find((a) => a.id === 'bp'),
  XK02: APPS.find((a) => a.id === 'bp'),
  MK01: APPS.find((a) => a.id === 'bp'),
  ME11: APPS.find((a) => a.id === 'bp'),
};
