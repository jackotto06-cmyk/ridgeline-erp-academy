// Every decision the player can make inside a week.

export type QtyLine = { materialId: string; qty: number };

export type Action =
  | { type: 'createRequisition'; lines: QtyLine[]; note?: string }
  | { type: 'approveRequisition'; prId: string }
  | { type: 'rejectRequisition'; prId: string }
  | { type: 'createPurchaseOrder'; vendorId: string; lines: QtyLine[]; prId?: string }
  | { type: 'expeditePurchaseOrder'; poId: string }
  | { type: 'cancelPurchaseOrder'; poId: string }
  | { type: 'postGoodsReceipt'; shipmentId: string }
  | { type: 'postInvoice'; invoiceId: string; amount: number }
  | { type: 'payInvoice'; invoiceId: string }
  | { type: 'disputeInvoice'; invoiceId: string };

export type ActionType = Action['type'];

export const ACTION_TYPES: readonly ActionType[] = [
  'createRequisition',
  'approveRequisition',
  'rejectRequisition',
  'createPurchaseOrder',
  'expeditePurchaseOrder',
  'cancelPurchaseOrder',
  'postGoodsReceipt',
  'postInvoice',
  'payInvoice',
  'disputeInvoice',
];
