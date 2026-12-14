// Every decision the player can make inside a week.

import type { StockType } from './types';

export type QtyLine = { materialId: string; qty: number };

export type Action =
  | { type: 'createRequisition'; lines: QtyLine[]; note?: string }
  | { type: 'approveRequisition'; prId: string }
  | { type: 'rejectRequisition'; prId: string }
  | { type: 'createPurchaseOrder'; vendorId: string; lines: QtyLine[]; prId?: string }
  | { type: 'expeditePurchaseOrder'; poId: string }
  | { type: 'cancelPurchaseOrder'; poId: string }
  | { type: 'postGoodsReceipt'; shipmentId: string; stockType?: StockType }
  | { type: 'postInvoice'; invoiceId: string; amount: number }
  | { type: 'payInvoice'; invoiceId: string }
  | { type: 'disputeInvoice'; invoiceId: string }
  // ----- Inventory: stock types -----
  | { type: 'transferStock'; materialId: string; qty: number; from: StockType; to: StockType }
  | { type: 'scrapStock'; materialId: string; qty: number; from: StockType }
  // ----- Order-to-cash -----
  /** Automatic shipping rules: ship partials, and which customer goes first when stock is short. */
  | { type: 'setOrderPolicy'; partialShipments?: boolean; priorityCustomerId?: string | null }
  | { type: 'createSalesOrder'; customerId: string; lines: QtyLine[]; requestedWeek?: number }
  | { type: 'createDelivery'; salesOrderId: string; qty?: number }
  | { type: 'postGoodsIssue'; deliveryId: string }
  | { type: 'createBilling'; deliveryId: string }
  /** Accept a customer claim for some or all of the units: creates a credit memo request. */
  | { type: 'approveClaim'; claimId: string; qty: number }
  | { type: 'rejectClaim'; claimId: string }
  | { type: 'createCreditMemo'; claimId: string };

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
  'transferStock',
  'scrapStock',
  'setOrderPolicy',
  'createSalesOrder',
  'createDelivery',
  'postGoodsIssue',
  'createBilling',
  'approveClaim',
  'rejectClaim',
  'createCreditMemo',
];
