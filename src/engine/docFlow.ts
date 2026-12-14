// Document flow: one row per purchase order linking the requisition, PO,
// shipment, goods receipt, invoice and payment, each with a status. This is
// the "integration" view of procure-to-pay: every document points at the last.

import type { SimState } from './types';
import { getVendor } from './state';

export type FlowStepKind =
  | 'requisition'
  | 'po'
  | 'shipment'
  | 'receipt'
  | 'invoice'
  | 'payment'
  // Order-to-cash (see salesFlow.ts)
  | 'salesOrder'
  | 'delivery'
  | 'goodsIssue'
  | 'claim'
  | 'billing'
  | 'customerPayment';

/** Procure-to-pay steps, in order. */
export const FLOW_STEPS: readonly FlowStepKind[] = ['requisition', 'po', 'shipment', 'receipt', 'invoice', 'payment'];
/** Order-to-cash steps, in order. */
export const SALES_FLOW_STEPS: readonly FlowStepKind[] = ['salesOrder', 'delivery', 'goodsIssue', 'claim', 'billing', 'customerPayment'];
export const ALL_FLOW_STEPS: readonly FlowStepKind[] = [...FLOW_STEPS, ...SALES_FLOW_STEPS];

/**
 * - done: finished cleanly
 * - waiting: in progress or waiting on someone (often you)
 * - late: behind its promised week
 * - blocked: cannot move on until a problem is fixed
 * - problem: finished, but in a way that cost money or broke a rule
 * - skipped: a step that should have happened and did not
 * - pending: not reached yet
 * - cancelled: the flow was stopped
 */
export type FlowStatus = 'done' | 'waiting' | 'late' | 'blocked' | 'problem' | 'skipped' | 'pending' | 'cancelled';

export type FlowStep = {
  kind: FlowStepKind;
  status: FlowStatus;
  /** Document id, when the document exists. */
  docId?: string;
  /** Short status word shown on the chip ("Matched", "2 wks late"). */
  label: string;
  /** One line of detail ("Promised week 3, now week 5"). */
  detail?: string;
  week?: number;
};

export type DocFlow = {
  poId: string;
  vendorId: string;
  vendorName: string;
  /** e.g. "40 × City frame" */
  summary: string;
  /** True once every step is done or the PO was cancelled. */
  finished: boolean;
  steps: FlowStep[];
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildDocFlow(state: SimState, poId: string): DocFlow | undefined {
  const po = state.docs.pos.find((p) => p.id === poId);
  if (!po) return undefined;
  const vendor = getVendor(state, po.vendorId);
  const nameOf = (id: string) => state.master.materials.find((m) => m.id === id)?.name ?? id;
  const pr = po.prId ? state.docs.prs.find((p) => p.id === po.prId) : undefined;
  const shipment = state.docs.shipments.find((s) => s.poId === po.id);
  const receipt = state.docs.receipts.find((r) => r.poId === po.id);
  const invoice = state.docs.invoices.find((i) => i.poId === po.id);
  const cancelled = po.status === 'cancelled';
  const steps: FlowStep[] = [];

  // Requisition. POs that existed before the player started have no requisition
  // on record, which is not the player's doing.
  if (pr) {
    steps.push({ kind: 'requisition', status: 'done', docId: pr.id, label: 'Approved', detail: `Week ${pr.week}`, week: pr.week });
  } else if (po.week < startWeek(state)) {
    steps.push({ kind: 'requisition', status: 'done', label: 'Before your time', detail: 'Approved earlier' });
  } else {
    steps.push({ kind: 'requisition', status: 'skipped', label: 'Skipped', detail: 'Maverick buying' });
  }

  // Purchase order.
  steps.push(
    cancelled
      ? { kind: 'po', status: 'cancelled', docId: po.id, label: 'Cancelled', week: po.week }
      : { kind: 'po', status: 'done', docId: po.id, label: 'Sent', detail: `Promised week ${po.dueWeek}`, week: po.week },
  );

  // Shipment.
  if (shipment) {
    const lateBy = shipment.week - po.dueWeek;
    steps.push({
      kind: 'shipment',
      status: lateBy > 0 ? 'late' : 'done',
      docId: shipment.id,
      label: lateBy > 0 ? `Arrived ${plural(lateBy, 'wk')} late` : 'Arrived on time',
      detail: `Week ${shipment.week}${po.expedited ? ', expedited' : ''}`,
      week: shipment.week,
    });
  } else if (cancelled) {
    steps.push({ kind: 'shipment', status: 'cancelled', label: 'Not shipped' });
  } else {
    const lateBy = Math.max(po.expectedWeek, state.week) - po.dueWeek;
    steps.push(
      lateBy > 0
        ? { kind: 'shipment', status: 'late', label: `${plural(lateBy, 'wk')} late`, detail: `Promised week ${po.dueWeek}, now week ${Math.max(po.expectedWeek, state.week)}` }
        : { kind: 'shipment', status: 'waiting', label: 'In transit', detail: `Due week ${po.expectedWeek}${po.expedited ? ', expedited' : ''}` },
    );
  }

  // Goods receipt.
  if (receipt) {
    const damaged = receipt.lines.reduce((s, l) => s + l.qtyDamaged, 0);
    const waited = shipment ? receipt.week - shipment.week : 0;
    steps.push({
      kind: 'receipt',
      status: damaged ? 'problem' : 'done',
      docId: receipt.id,
      label: damaged ? `${damaged} damaged (OS&D)` : 'Posted',
      detail: `Week ${receipt.week}${waited > 0 ? `, ${plural(waited, 'wk')} on the dock` : ''}`,
      week: receipt.week,
    });
  } else if (shipment) {
    const waited = state.week - shipment.week;
    steps.push({
      kind: 'receipt',
      status: waited > 0 ? 'blocked' : 'waiting',
      label: 'On the dock',
      detail: waited > 0 ? `Waiting ${plural(waited, 'wk')}; parts unusable` : 'Post a goods receipt',
    });
  } else {
    steps.push({ kind: 'receipt', status: cancelled ? 'cancelled' : 'pending', label: cancelled ? 'Not needed' : 'Not yet' });
  }

  // Invoice and payment.
  if (!invoice) {
    steps.push({ kind: 'invoice', status: cancelled ? 'cancelled' : 'pending', label: cancelled ? 'Not billed' : 'Not yet' });
    steps.push({ kind: 'payment', status: cancelled ? 'cancelled' : 'pending', label: cancelled ? 'Nothing owed' : 'Not yet' });
  } else {
    const m = invoice.matchStatus;
    const invoiceStep: FlowStep =
      invoice.posted === false
        ? { kind: 'invoice', status: 'waiting', docId: invoice.id, label: 'Not posted', detail: 'Waiting in accounts payable' }
        : m === 'matched'
        ? { kind: 'invoice', status: 'done', docId: invoice.id, label: 'Matched', detail: `$${Math.round(invoice.total).toLocaleString('en-US')}` }
        : m === 'awaiting_receipt'
          ? { kind: 'invoice', status: 'waiting', docId: invoice.id, label: 'Needs receipt', detail: 'Cannot match without a GR' }
          : m === 'disputed'
            ? { kind: 'invoice', status: 'waiting', docId: invoice.id, label: 'Disputed', detail: 'Correction on its way' }
            : {
                kind: 'invoice',
                status: invoice.paid ? 'problem' : 'blocked',
                docId: invoice.id,
                label: m === 'price_variance' ? 'Price variance' : 'Qty variance',
                detail: invoice.matchNotes[0],
              };
    invoiceStep.week = invoice.week;
    steps.push(invoiceStep);

    const lateFee = state.finance.ledger.some((e) => e.category === 'late_fee' && e.ref === invoice.id);
    if (invoice.paid) {
      const unmatched = m !== 'matched';
      steps.push({
        kind: 'payment',
        status: unmatched || lateFee ? 'problem' : 'done',
        label: unmatched ? 'Paid unmatched' : lateFee ? 'Paid late' : 'Paid',
        detail: `Week ${invoice.paidWeek}`,
        week: invoice.paidWeek,
      });
    } else if (state.week >= invoice.dueWeek) {
      steps.push({ kind: 'payment', status: 'late', label: lateFee ? 'Past due, fee charged' : 'Due now', detail: `Due week ${invoice.dueWeek}` });
    } else {
      const discount = invoice.discountWeek !== undefined && state.week <= invoice.discountWeek;
      steps.push({
        kind: 'payment',
        status: 'waiting',
        label: `Due week ${invoice.dueWeek}`,
        detail: discount ? `2% off by week ${invoice.discountWeek}` : undefined,
      });
    }
  }

  const finished = cancelled || steps.every((s) => s.status === 'done' || s.status === 'problem' || s.status === 'skipped');
  return {
    poId: po.id,
    vendorId: vendor.id,
    vendorName: vendor.name,
    summary: po.lines.map((l) => `${l.qty} × ${nameOf(l.materialId)}`).join(', '),
    finished,
    steps,
  };
}

/** One flow per purchase order, newest first. */
export function buildDocFlows(state: SimState): DocFlow[] {
  return [...state.docs.pos]
    .reverse()
    .map((po) => buildDocFlow(state, po.id))
    .filter((f): f is DocFlow => !!f);
}

/** The week the run began. Documents dated earlier came with the scenario. */
export function startWeek(state: SimState): number {
  return state.kpiHistory[0]?.week ?? state.week;
}
