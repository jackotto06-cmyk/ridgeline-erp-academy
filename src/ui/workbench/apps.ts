import type { SimState } from '../../engine';

export type AppId =
  | 'pr-create'
  | 'pr-release'
  | 'po-create'
  | 'po-list'
  | 'gr-post'
  | 'stock'
  | 'inv-post'
  | 'inv-blocked'
  | 'pay-run'
  | 'doc-flow';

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
    subtitle: 'Trace a purchase',
    group: 'Accounts payable',
  },
];

export function findApp(input: string): WbApp | undefined {
  const c = input.trim().toUpperCase().replace(/^\/N/, '');
  if (!c) return undefined;
  return APPS.find((a) => a.code === c || a.sap.toUpperCase() === c);
}
