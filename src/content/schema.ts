// Zod schemas for every content file. The loader validates all content at
// startup and the content test validates it in CI, so a typo fails loudly.

import { z } from 'zod';
import { ACTION_TYPES, FLOW_STEPS, type ActionType, type FlowStepKind } from '../engine';

const id = z.string().regex(/^[a-z0-9-]+$/, 'ids use lowercase letters, digits and dashes');

// ---------- Lessons ----------
export const calloutSchema = z.object({
  kind: z.enum(['real-world', 'tip', 'watch-out']),
  text: z.string().min(1),
});

const flowStepKind = z.enum(FLOW_STEPS as [FlowStepKind, ...FlowStepKind[]]);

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
});

// ---------- Engine actions (mirror of engine/actions.ts) ----------
const qtyLine = z.object({ materialId: z.string(), qty: z.number().int().positive() });

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('createRequisition'), lines: z.array(qtyLine).min(1), note: z.string().optional() }),
  z.object({ type: z.literal('approveRequisition'), prId: z.string() }),
  z.object({ type: z.literal('rejectRequisition'), prId: z.string() }),
  z.object({ type: z.literal('createPurchaseOrder'), vendorId: z.string(), lines: z.array(qtyLine).min(1), prId: z.string().optional() }),
  z.object({ type: z.literal('expeditePurchaseOrder'), poId: z.string() }),
  z.object({ type: z.literal('cancelPurchaseOrder'), poId: z.string() }),
  z.object({ type: z.literal('postGoodsReceipt'), shipmentId: z.string() }),
  z.object({ type: z.literal('postInvoice'), invoiceId: z.string(), amount: z.number() }),
  z.object({ type: z.literal('payInvoice'), invoiceId: z.string() }),
  z.object({ type: z.literal('disputeInvoice'), invoiceId: z.string() }),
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
      demand: z.array(demandStream),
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
          onTimeRate: z.number().min(0).max(1),
          qualityRate: z.number().min(0).max(1),
          invoiceErrorRate: z.number().min(0).max(1),
        })
        .partial(),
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

const kpiId = z.enum([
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
export type Activity = z.infer<typeof activitySchema>;
export type ProcessOrderActivity = z.infer<typeof processOrderSchema>;
export type ScenarioDecisionActivity = z.infer<typeof scenarioDecisionSchema>;
export type ExceptionHuntActivity = z.infer<typeof exceptionHuntSchema>;
export type RunTheBusinessActivity = z.infer<typeof runTheBusinessSchema>;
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
  z.object({ kind: z.literal('receipt'), materialId: z.string().optional() }),
  z.object({
    kind: z.literal('invoice'),
    vendorId: z.string().optional(),
    posted: z.boolean().optional(),
    status: z.array(matchStatus).optional(),
    disputed: z.boolean().optional(),
    paid: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('opened'), app: z.string() }),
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
        audit: z.enum(['posWithoutRequisition', 'invoicesPaidUnmatched', 'invoicesPastDue']),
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

export const TRACKS = ['procurement', 'inventory', 'order-to-cash', 'planning', 'master-data'] as const;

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
