// Every decision the player can make inside a week.

import type { LotSizing, MaterialType, MaterialView, MrpType, PaymentTerms, StockType } from './types';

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
  | { type: 'createCreditMemo'; claimId: string }
  // ----- Planning (Module 4) -----
  /** Run MRP for one material, or for every material when materialId is missing. */
  | { type: 'runMrp'; materialId?: string }
  /** Turn a purchase planned order into a purchase requisition. */
  | { type: 'convertPlannedOrder'; plannedOrderId: string }
  /** Change the MRP view of a material: how it is planned and how much is ordered. */
  | ({ type: 'setPlanningParams'; materialId: string } & PlanningParams)
  // ----- Production (Module 5) -----
  /**
   * Create a production order. startWeek defaults to this week and dueWeek to the start week.
   * release: true releases it to the shop floor in the same step.
   */
  | { type: 'createProductionOrder'; materialId: string; qty: number; startWeek?: number; dueWeek?: number; release?: boolean }
  /** Release to the shop floor, after an availability check of the components. */
  | { type: 'releaseProductionOrder'; orderId: string }
  /** Cancel an order not yet started, or technically complete one the shop has started. */
  | { type: 'cancelProductionOrder'; orderId: string }
  /** Plan this many units of overtime each week, from 0 up to the shop's overtime capacity. */
  | { type: 'setOvertime'; units: number }
  // ----- Master data -----
  | {
      type: 'createMaterial';
      id: string;
      name: string;
      materialType: MaterialType;
      views: Partial<Record<MaterialView, boolean>>;
      standardCost?: number;
      salesPrice?: number;
    } & PlanningParams
  | {
      type: 'changeMaterial';
      materialId: string;
      name?: string;
      views?: Partial<Record<MaterialView, boolean>>;
      standardCost?: number;
      salesPrice?: number;
    } & PlanningParams
  | { type: 'createVendor'; name: string; leadTimeWeeks: number; paymentTerms: PaymentTerms; prices: Record<string, number> }
  | { type: 'changeVendor'; vendorId: string; leadTimeWeeks?: number; paymentTerms?: PaymentTerms; prices?: Record<string, number> };

/** MRP view fields. null clears a value. */
export type PlanningParams = {
  mrpType?: MrpType;
  safetyStock?: number | null;
  reorderPoint?: number | null;
  lotSizing?: LotSizing;
  fixedLotSize?: number | null;
  minLotSize?: number | null;
  preferredVendorId?: string | null;
};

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
  'runMrp',
  'convertPlannedOrder',
  'setPlanningParams',
  'createProductionOrder',
  'releaseProductionOrder',
  'cancelProductionOrder',
  'setOvertime',
  'createMaterial',
  'changeMaterial',
  'createVendor',
  'changeVendor',
];
