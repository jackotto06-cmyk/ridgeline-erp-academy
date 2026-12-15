// Zod schemas for every content file. The loader validates all content at
// startup and the content test validates it in CI, so a typo fails loudly.

import { z } from 'zod';
import { ACTION_TYPES, ALL_FLOW_STEPS, type ActionType, type FlowStepKind } from '../engine';

const id = z.string().regex(/^[a-z0-9-]+$/, 'ids use lowercase letters, digits and dashes');

// ---------- Lessons ----------
export const calloutSchema = z.object({
  kind: z.enum(['real-world', 'tip', 'watch-out']),
  text: z.string().min(1),
});

const flowStepKind = z.enum(ALL_FLOW_STEPS as [FlowStepKind, ...FlowStepKind[]]);

/** A document-flow diagram drawn inside a lesson screen. `highlight` draws the eye to the steps that matter. */
export const docFlowDiagramSchema = z.object({
  type: z.literal('docflow'),
  steps: z
    .array(
      z.object({
        kind: flowStepKind,
        status: z.enum(['done', 'waiting', 'late', 'blocked', 'problem', 'skipped', 'pending', 'cancelled']),
        docId: z.string().optional(),
        label: z.string().min(1),
        detail: z.string().optional(),
      }),
    )
    .min(2),
  highlight: z.array(flowStepKind).default([]),
  caption: z.string().optional(),
});

/** Points at one screen of a lesson (0-based). */
const lessonLink = { lessonId: id, screen: z.number().int().nonnegative().default(0) };

/**
 * A retrieval question about a lesson. Shown as a quick check at the end of the
 * lesson, then brought back in the spaced review on the home screen, so ids
 * must be unique across all lessons. `screen` (0-based) is the lesson screen
 * that teaches the answer; wrong answers link back to it.
 */
const lessonCheckBase = {
  id,
  prompt: z.string().min(1),
  /** One or two sentences: why the answer is right. Shown after every answer. */
  explain: z.string().min(1),
  screen: z.number().int().nonnegative(),
};

export const choiceCheckSchema = z.object({
  ...lessonCheckBase,
  kind: z.literal('choice'),
  options: z.array(z.string().min(1)).min(2).max(5),
  /** 0-based index of the right option. */
  answer: z.number().int().nonnegative(),
});

export const numericCheckSchema = z.object({
  ...lessonCheckBase,
  kind: z.literal('numeric'),
  answer: z.number(),
  /** How far off an answer may be and still count (absolute, same unit as the answer). */
  tolerance: z.number().nonnegative().default(0),
  /** Shown before and after the input box, e.g. "$" or "%". */
  prefix: z.string().optional(),
  suffix: z.string().optional(),
});

export const lessonCheckSchema = z.discriminatedUnion('kind', [choiceCheckSchema, numericCheckSchema]);

export const lessonSchema = z.object({
  id,
  title: z.string().min(1),
  summary: z.string().min(1),
  minutes: z.number().int().positive(),
  screens: z
    .array(
      z.object({
        title: z.string().min(1),
        body: z.string().min(1),
        callout: calloutSchema.optional(),
        diagram: docFlowDiagramSchema.optional(),
      }),
    )
    .min(2)
    .max(4),
  keyTerms: z.array(z.object({ term: z.string(), definition: z.string() })).default([]),
  /** Optional "predict first" question asked before screen 1. No score; the lesson answers it on `screen`. */
  predict: choiceCheckSchema.optional(),
  /** Quick check at the end of the lesson. Each one also joins the spaced review. */
  checks: z.array(lessonCheckSchema).max(4).default([]),
});

// ---------- Engine actions (mirror of engine/actions.ts) ----------
const qtyLine = z.object({ materialId: z.string(), qty: z.number().int().positive() });
const stockType = z.enum(['unrestricted', 'quality', 'blocked']);
const mrpType = z.enum(['PD', 'VB', 'ND']);
const lotSizing = z.enum(['EX', 'FX']);
const paymentTerms = z.enum(['NET15', 'NET30', '2/10NET30']);
const materialView = z.enum(['purchasing', 'mrp', 'accounting', 'sales']);
const views = z.partialRecord(materialView, z.boolean());
const planningFields = {
  mrpType: mrpType.optional(),
  safetyStock: z.number().int().nonnegative().nullable().optional(),
  reorderPoint: z.number().int().nonnegative().nullable().optional(),
  lotSizing: lotSizing.optional(),
  fixedLotSize: z.number().int().nonnegative().nullable().optional(),
  minLotSize: z.number().int().nonnegative().nullable().optional(),
  preferredVendorId: z.string().nullable().optional(),
};

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('createRequisition'), lines: z.array(qtyLine).min(1), note: z.string().optional() }),
  z.object({ type: z.literal('approveRequisition'), prId: z.string() }),
  z.object({ type: z.literal('rejectRequisition'), prId: z.string() }),
  z.object({ type: z.literal('createPurchaseOrder'), vendorId: z.string(), lines: z.array(qtyLine).min(1), prId: z.string().optional() }),
  z.object({ type: z.literal('expeditePurchaseOrder'), poId: z.string() }),
  z.object({ type: z.literal('cancelPurchaseOrder'), poId: z.string() }),
  z.object({ type: z.literal('postGoodsReceipt'), shipmentId: z.string(), stockType: stockType.optional() }),
  z.object({ type: z.literal('postInvoice'), invoiceId: z.string(), amount: z.number() }),
  z.object({ type: z.literal('payInvoice'), invoiceId: z.string() }),
  z.object({ type: z.literal('disputeInvoice'), invoiceId: z.string() }),
  z.object({ type: z.literal('transferStock'), materialId: z.string(), qty: z.number().int().positive(), from: stockType, to: stockType }),
  z.object({ type: z.literal('scrapStock'), materialId: z.string(), qty: z.number().int().positive(), from: stockType }),
  z.object({ type: z.literal('setOrderPolicy'), partialShipments: z.boolean().optional(), priorityCustomerId: z.string().nullable().optional() }),
  z.object({ type: z.literal('createSalesOrder'), customerId: z.string(), lines: z.array(qtyLine).min(1), requestedWeek: z.number().int().optional() }),
  z.object({ type: z.literal('createDelivery'), salesOrderId: z.string(), qty: z.number().int().positive().optional() }),
  z.object({ type: z.literal('postGoodsIssue'), deliveryId: z.string() }),
  z.object({ type: z.literal('createBilling'), deliveryId: z.string() }),
  z.object({ type: z.literal('approveClaim'), claimId: z.string(), qty: z.number().int().positive() }),
  z.object({ type: z.literal('rejectClaim'), claimId: z.string() }),
  z.object({ type: z.literal('createCreditMemo'), claimId: z.string() }),
  z.object({ type: z.literal('runMrp'), materialId: z.string().optional() }),
  z.object({ type: z.literal('convertPlannedOrder'), plannedOrderId: z.string() }),
  z.object({ type: z.literal('setPlanningParams'), materialId: z.string(), ...planningFields }),
  z.object({
    type: z.literal('createProductionOrder'),
    materialId: z.string(),
    qty: z.number().int().positive(),
    startWeek: z.number().int().positive().optional(),
    dueWeek: z.number().int().positive().optional(),
    release: z.boolean().optional(),
  }),
  z.object({ type: z.literal('releaseProductionOrder'), orderId: z.string() }),
  z.object({ type: z.literal('cancelProductionOrder'), orderId: z.string() }),
  z.object({ type: z.literal('setOvertime'), units: z.number().int().nonnegative() }),
  z.object({
    type: z.literal('createMaterial'),
    id: z.string(),
    name: z.string(),
    materialType: z.enum(['raw', 'finished']),
    views,
    standardCost: z.number().optional(),
    salesPrice: z.number().optional(),
    ...planningFields,
  }),
  z.object({
    type: z.literal('changeMaterial'),
    materialId: z.string(),
    name: z.string().optional(),
    views: views.optional(),
    standardCost: z.number().optional(),
    salesPrice: z.number().optional(),
    ...planningFields,
  }),
  z.object({ type: z.literal('createVendor'), name: z.string(), leadTimeWeeks: z.number().int(), paymentTerms, prices: z.record(z.string(), z.number()) }),
  z.object({
    type: z.literal('changeVendor'),
    vendorId: z.string(),
    leadTimeWeeks: z.number().int().optional(),
    paymentTerms: paymentTerms.optional(),
    prices: z.record(z.string(), z.number()).optional(),
  }),
]);

// ---------- Scenarios ----------
const demandStream = z.object({
  materialId: z.string(),
  customerIds: z.array(z.string()).min(1),
  meanPerWeek: z.number().nonnegative(),
  variability: z.number().min(0).max(1),
  orderSize: z.number().positive(),
});

export const scenarioSchema = z.object({
  id,
  title: z.string().optional(),
  seed: z.number().int(),
  startWeek: z.number().int().positive().optional(),
  cash: z.number(),
  config: z
    .object({
      holdingRatePerWeek: z.number(),
      weeklyOverhead: z.number(),
      expediteFeeRate: z.number(),
      priceTolerance: z.number(),
      lateFeeRate: z.number(),
      assemblyCapacity: z.number().int(),
      finishedGoodsTarget: z.number().int(),
      customerLeadWeeks: z.number().int().positive(),
      cancelAfterWeeksLate: z.number().int().positive(),
      autoReceive: z.boolean(),
      manualInvoiceEntry: z.boolean(),
      manualOrderToCash: z.boolean(),
      partialShipments: z.boolean(),
      priorityCustomerId: z.string(),
      customerPaymentWeeks: z.number().int().positive(),
      demand: z.array(demandStream),
      forecast: z.array(z.object({ materialId: z.string(), week: z.number().int(), qty: z.number().int().nonnegative() })),
      mrpHorizonWeeks: z.number().int().positive(),
      autoReorder: z.boolean(),
      autoPayInvoices: z.boolean(),
      orderCostPerPo: z.number().nonnegative(),
      productionOrders: z.boolean(),
      scrapRate: z.number().min(0).max(0.5),
      overtimeCapacity: z.number().int().nonnegative(),
      overtimeUnits: z.number().int().nonnegative(),
      overtimeCostPerUnit: z.number().nonnegative(),
    })
    .partial()
    .optional(),
  inventory: z.record(z.string(), z.number().int().nonnegative()),
  vendorOverrides: z
    .record(
      z.string(),
      z
        .object({
          leadTimeWeeks: z.number().int().positive(),
          actualLeadTimeWeeks: z.number().int().positive(),
          onTimeRate: z.number().min(0).max(1),
          qualityRate: z.number().min(0).max(1),
          invoiceErrorRate: z.number().min(0).max(1),
          prices: z.record(z.string(), z.number().positive()),
        })
        .partial(),
    )
    .optional(),
  materialOverrides: z
    .record(
      z.string(),
      z
        .object({
          name: z.string(),
          standardCost: z.number().positive(),
          views,
          mrpType,
          safetyStock: z.number().int().nonnegative(),
          reorderPoint: z.number().int().nonnegative(),
          lotSizing,
          fixedLotSize: z.number().int().positive(),
          minLotSize: z.number().int().nonnegative(),
          preferredVendorId: z.string(),
        })
        .partial(),
    )
    .optional(),
  extraMaterials: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,17}$/),
        name: z.string().min(1),
        type: z.enum(['raw', 'finished']),
        uom: z.literal('ea').default('ea'),
        standardCost: z.number().nonnegative(),
        salesPrice: z.number().positive().optional(),
        views: views.optional(),
      }),
    )
    .optional(),
  openPurchaseOrders: z
    .array(
      z.object({
        id: z.string().optional(),
        vendorId: z.string(),
        lines: z.array(qtyLine).min(1),
        dueInWeeks: z.number().int(),
        lockedArrival: z.boolean().optional(),
        arrivesInWeeks: z.number().int().optional(),
      }),
    )
    .optional(),
  openSalesOrders: z
    .array(
      z.object({
        customerId: z.string(),
        materialId: z.string(),
        qty: z.number().int().positive(),
        requestedInWeeks: z.number().int(),
      }),
    )
    .optional(),
  openProductionOrders: z
    .array(
      z.object({
        materialId: z.string(),
        qty: z.number().int().positive(),
        startInWeeks: z.number().int(),
        dueInWeeks: z.number().int(),
        released: z.boolean().optional(),
      }),
    )
    .optional(),
  qualityStock: z.record(z.string(), z.number().int().nonnegative()).optional(),
  blockedStock: z.record(z.string(), z.number().int().nonnegative()).optional(),
  pastDeliveries: z
    .array(
      z.object({
        customerId: z.string(),
        materialId: z.string(),
        qty: z.number().int().positive(),
        shippedWeeksAgo: z.number().int().positive(),
        pod: z.object({ received: z.number().int().nonnegative(), damaged: z.number().int().nonnegative() }).optional(),
        paid: z.boolean().optional(),
        claim: z.object({ reason: z.enum(['short', 'damaged', 'over']), qty: z.number().int().positive(), text: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

// ---------- Activities ----------
const activityBase = {
  id,
  title: z.string().min(1),
  intro: z.string().min(1),
  lessonIds: z.array(id).default([]),
  difficulty: z.number().int().min(1).max(3),
  scoring: z.object({ maxPoints: z.number().int().positive(), passAt: z.number().int().nonnegative() }),
};

export const processOrderSchema = z.object({
  ...activityBase,
  type: z.literal('process-order'),
  steps: z.array(z.object({ id, label: z.string(), hint: z.string().optional() })).min(3),
  correctOrder: z.array(id),
  explanation: z.string(),
});

export const scenarioDecisionSchema = z.object({
  ...activityBase,
  type: z.literal('scenario-decision'),
  scenarioId: id,
  situation: z.string(),
  prompt: z.string(),
  simulateWeeks: z.number().int().positive(),
  options: z
    .array(
      z.object({
        id,
        label: z.string(),
        description: z.string(),
        actions: z.array(actionSchema),
        points: z.number().int().nonnegative(),
        feedback: z.string(),
      }),
    )
    .min(2),
  /** Shown in the debrief after the player chooses. */
  debrief: z.object({ text: z.string().min(1), ...lessonLink }).optional(),
});

const docLine = z.object({ materialId: z.string(), qty: z.number().int().nonnegative(), unitPrice: z.number().nonnegative() });

export const exceptionReasonId = z.enum(['matched', 'price_variance', 'qty_variance', 'awaiting_receipt']);

export const exceptionHuntSchema = z.object({
  ...activityBase,
  type: z.literal('exception-hunt'),
  priceTolerance: z.number().min(0),
  reasons: z.array(z.object({ id: exceptionReasonId, label: z.string(), action: z.string() })).min(2),
  cases: z
    .array(
      z.object({
        id,
        vendorName: z.string(),
        po: z.object({ id: z.string(), lines: z.array(docLine).min(1) }),
        receipt: z
          .object({
            id: z.string(),
            lines: z.array(z.object({ materialId: z.string(), qtyReceived: z.number().int(), qtyDamaged: z.number().int() })),
          })
          .nullable(),
        invoice: z.object({ id: z.string(), lines: z.array(docLine).min(1) }),
        answer: exceptionReasonId,
        explanation: z.string(),
      }),
    )
    .min(2),
});

/** Compare master records with what the business knows and say what is wrong with each. */
export const recordAuditSchema = z.object({
  ...activityBase,
  type: z.literal('record-audit'),
  /** The verdicts the player picks from, such as fine, missing view or duplicate. */
  reasons: z.array(z.object({ id, label: z.string().min(1), fix: z.string().min(1) })).min(2),
  cases: z
    .array(
      z.object({
        id,
        recordType: z.enum(['material', 'supplier', 'customer', 'bom']),
        title: z.string().min(1),
        fields: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).min(1),
        /** What the business knows that the record does not show. */
        context: z.string().min(1),
        answer: id,
        explanation: z.string().min(1),
      }),
    )
    .min(2),
});

const kpiId = z.enum([
  'orderingCost',
  'profit',
  'overtimeCost',
  'unitsScrapped',
  'otif',
  'fillRate',
  'totalCost',
  'lowestCash',
  'avgInventoryValue',
  'endingCash',
  'lostOrders',
  'invoicesPaidUnmatched',
  'posWithoutRequisition',
  'invoicesPastDue',
]);

export const kpiTargetSchema = z.object({
  kpi: kpiId,
  op: z.enum(['>=', '<=']),
  value: z.number(),
  label: z.string(),
  points: z.number().int().nonnegative(),
});

export const runTheBusinessSchema = z.object({
  ...activityBase,
  type: z.literal('run-the-business'),
  scenarioId: id,
  weeks: z.number().int().positive(),
  allowedActions: z.array(z.enum(ACTION_TYPES as [ActionType, ...ActionType[]])).optional(),
  briefing: z.array(z.string()).min(1),
  kpiTargets: z.array(kpiTargetSchema).min(1),
  /** Advice shown in the debrief for each missed target. */
  debrief: z
    .object({ tips: z.array(z.object({ kpi: kpiId, text: z.string().min(1), ...lessonLink })) })
    .optional(),
});

export const activitySchema = z.discriminatedUnion('type', [
  processOrderSchema,
  scenarioDecisionSchema,
  exceptionHuntSchema,
  runTheBusinessSchema,
  recordAuditSchema,
]);

// ---------- Modules ----------
export const moduleSchema = z.object({
  id,
  number: z.number().int().positive(),
  title: z.string(),
  summary: z.string(),
  status: z.enum(['available', 'coming-soon']),
  topics: z.array(z.string()).default([]),
  sequence: z.array(z.object({ kind: z.enum(['lesson', 'activity']), id })).default([]),
});

export type Lesson = z.infer<typeof lessonSchema>;
export type LessonCheck = z.infer<typeof lessonCheckSchema>;
export type ChoiceCheck = z.infer<typeof choiceCheckSchema>;
export type Activity = z.infer<typeof activitySchema>;
export type ProcessOrderActivity = z.infer<typeof processOrderSchema>;
export type ScenarioDecisionActivity = z.infer<typeof scenarioDecisionSchema>;
export type ExceptionHuntActivity = z.infer<typeof exceptionHuntSchema>;
export type RunTheBusinessActivity = z.infer<typeof runTheBusinessSchema>;
export type RecordAuditActivity = z.infer<typeof recordAuditSchema>;
export type KpiTarget = z.infer<typeof kpiTargetSchema>;
export type DocFlowDiagram = z.infer<typeof docFlowDiagramSchema>;
export type ModuleDef = z.infer<typeof moduleSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;

// ---------- Topic courses ----------
// A course is a short, standalone path through one topic. Steps can reuse
// module lessons and activities, add a quick check, or open a Workbench lab.

export const quickCheckQuestionSchema = z.object({
  q: z.string().min(1),
  options: z.array(z.string().min(1)).min(2).max(5),
  /** 0-based index of the right option. */
  answer: z.number().int().nonnegative(),
  why: z.string().min(1),
});

const matchStatus = z.enum(['awaiting_receipt', 'matched', 'price_variance', 'qty_variance', 'disputed']);

/** What must be true in the simulation (or which app must have been opened) for a lab task to count as done. */
export const labCheckSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('requisition'),
    materialId: z.string().optional(),
    minQty: z.number().int().positive().optional(),
    /** Any of these statuses counts. Approved and converted both mean it was released. */
    status: z.array(z.enum(['open', 'approved', 'rejected', 'converted'])).optional(),
  }),
  z.object({
    kind: z.literal('po'),
    vendorId: z.string().optional(),
    materialId: z.string().optional(),
    minQty: z.number().int().positive().optional(),
    withRequisition: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('receipt'), materialId: z.string().optional(), stockType: stockType.optional() }),
  z.object({
    kind: z.literal('invoice'),
    vendorId: z.string().optional(),
    posted: z.boolean().optional(),
    status: z.array(matchStatus).optional(),
    disputed: z.boolean().optional(),
    paid: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('opened'), app: z.string() }),
  z.object({
    kind: z.literal('salesOrder'),
    customerId: z.string().optional(),
    materialId: z.string().optional(),
    minQty: z.number().int().positive().optional(),
  }),
  z.object({
    kind: z.literal('delivery'),
    customerId: z.string().optional(),
    goodsIssued: z.boolean().optional(),
    /** At least this many units on deliveries that match. */
    minQty: z.number().int().positive().optional(),
  }),
  z.object({
    kind: z.literal('billing'),
    customerId: z.string().optional(),
    billKind: z.enum(['invoice', 'credit_memo']).default('invoice'),
    cleared: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('claim'),
    customerId: z.string().optional(),
    status: z.array(z.enum(['open', 'approved', 'rejected', 'credited'])).optional(),
    approvedQty: z.number().int().nonnegative().optional(),
  }),
  z.object({
    kind: z.literal('stock'),
    materialId: z.string(),
    stockType,
    min: z.number().int().nonnegative().optional(),
    max: z.number().int().nonnegative().optional(),
  }),
  z.object({
    kind: z.literal('material'),
    materialId: z.string(),
    /** Views the record must have. */
    views: z.array(materialView).optional(),
    materialType: z.enum(['raw', 'finished']).optional(),
    mrpType: mrpType.optional(),
    minSafetyStock: z.number().int().nonnegative().optional(),
    minReorderPoint: z.number().int().nonnegative().optional(),
    minStandardCost: z.number().nonnegative().optional(),
  }),
  z.object({
    kind: z.literal('vendor'),
    vendorId: z.string().optional(),
    /** Only suppliers created during the lab count. */
    created: z.boolean().optional(),
    /** The planned delivery time the record must hold. */
    leadTimeWeeks: z.number().int().positive().optional(),
    sellsMaterialId: z.string().optional(),
    paymentTerms: paymentTerms.optional(),
  }),
  z.object({ kind: z.literal('mrpRun'), materialId: z.string().optional() }),
  z.object({
    kind: z.literal('plannedOrder'),
    materialId: z.string().optional(),
    status: z.array(z.enum(['open', 'converted'])).optional(),
    planKind: z.enum(['purchase', 'production']).optional(),
  }),
  z.object({
    kind: z.literal('productionOrder'),
    materialId: z.string().optional(),
    status: z.array(z.enum(['created', 'released', 'completed', 'cancelled'])).optional(),
    /** At least this many units on one matching order. */
    minQty: z.number().int().positive().optional(),
    /** Only orders converted from an MRP planned order count. */
    fromPlannedOrder: z.boolean().optional(),
    /** The order's finish week is no later than this. */
    dueBy: z.number().int().positive().optional(),
    /** The order's start week is no later than this. */
    startBy: z.number().int().positive().optional(),
  }),
  /** Every open production order is scheduled to finish by its finish week (and there is at least one). */
  z.object({ kind: z.literal('schedule') }),
  z.object({ kind: z.literal('overtime'), min: z.number().int().nonnegative().optional(), max: z.number().int().nonnegative().optional() }),
  z.object({
    kind: z.literal('movement'),
    materialId: z.string().optional(),
    from: stockType.optional(),
    /** Where the units went; "scrap" for a write-off. */
    to: z.enum(['unrestricted', 'quality', 'blocked', 'scrap']).optional(),
    /** Total units across every matching movement. */
    minQty: z.number().int().positive().optional(),
  }),
]);

export const labSchema = z.object({
  id,
  title: z.string().min(1),
  scenarioId: id,
  /** Weeks to run before the student starts, so deliveries and invoices are already waiting. */
  startWeeks: z.number().int().nonnegative().default(0),
  briefing: z.string().min(1),
  tasks: z
    .array(z.object({ id, text: z.string().min(1), hint: z.string().min(1), done: labCheckSchema }))
    .min(1),
  /** Points taken off for bad habits, read from the engine's audit tallies. */
  penalties: z
    .array(
      z.object({
        audit: z.enum(['posWithoutRequisition', 'invoicesPaidUnmatched', 'invoicesPastDue', 'creditsWithoutProof', 'validClaimsRejected']),
        points: z.number().int().positive(),
        text: z.string().min(1),
      }),
    )
    .default([]),
  passAt: z.number().int().min(0).max(100).default(70),
  /** Shown when the lab is finished. */
  debrief: z.object({ text: z.string().min(1), ...lessonLink }).optional(),
});

export const courseStepSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('lesson'), lessonId: id }),
  z.object({ type: z.literal('activity'), activityId: id }),
  z.object({
    type: z.literal('check'),
    id,
    title: z.string().min(1).default('Quick check'),
    questions: z.array(quickCheckQuestionSchema).min(1).max(6),
  }),
  z.object({ type: z.literal('lab'), labId: id }),
]);

export const TRACKS = ['procurement', 'inventory', 'order-to-cash', 'planning', 'production', 'master-data'] as const;

export const courseSchema = z.object({
  id,
  title: z.string().min(1),
  track: z.enum(TRACKS),
  /** Order on the course list. */
  order: z.number().int().default(100),
  status: z.enum(['available', 'coming-soon']).default('available'),
  minutes: z.number().int().positive(),
  summary: z.string().min(1),
  outcomes: z.array(z.string().min(1)).default([]),
  /** Real SAP transactions the course practices, shown as reference tags. */
  sapEquivalents: z.array(z.string()).default([]),
  steps: z.array(courseStepSchema).default([]),
});

export type QuickCheckQuestion = z.infer<typeof quickCheckQuestionSchema>;
export type LabCheck = z.infer<typeof labCheckSchema>;
export type Lab = z.infer<typeof labSchema>;
export type CourseStep = z.infer<typeof courseStepSchema>;
export type Course = z.infer<typeof courseSchema>;
export type Track = (typeof TRACKS)[number];
