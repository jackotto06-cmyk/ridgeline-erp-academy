// Sales document flow: one row per sales order linking the order, delivery,
// goods issue, proof of delivery or claim, billing document and customer payment.
// The order-to-cash twin of the purchase-order flow in docFlow.ts.

import type { SimState } from './types';
import type { FlowStep } from './docFlow';
import { customerName, orderQty, podDeviation, shippedQty } from './processes/orderToCash';

export type SalesFlow = {
  soId: string;
  customerId: string;
  customerName: string;
  /** e.g. "20 × City bike" */
  summary: string;
  finished: boolean;
  steps: FlowStep[];
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildSalesFlow(state: SimState, soId: string): SalesFlow | undefined {
  const so = state.docs.salesOrders.find((o) => o.id === soId);
  if (!so) return undefined;
  const nameOf = (id: string) => state.master.materials.find((m) => m.id === id)?.name ?? id;
  const deliveries = state.docs.deliveries.filter((d) => d.soId === so.id);
  const dlv = deliveries[deliveries.length - 1];
  const invoice = [...state.docs.bills].reverse().find((b) => b.kind === 'invoice' && b.soId === so.id);
  const claim = [...state.docs.claims].reverse().find((c) => c.soId === so.id);
  const credit = claim?.creditMemoId ? state.docs.bills.find((b) => b.id === claim.creditMemoId) : undefined;
  const cancelled = so.status === 'cancelled';
  const steps: FlowStep[] = [];
  const qty = orderQty(so);
  const short = so.confirmedQty !== undefined && so.confirmedQty < qty && so.status === 'open';

  // Sales order.
  steps.push(
    cancelled
      ? { kind: 'salesOrder', status: 'cancelled', docId: so.id, label: 'Cancelled', week: so.week }
      : {
          kind: 'salesOrder',
          status: short ? 'waiting' : 'done',
          docId: so.id,
          label: short ? `${so.confirmedQty} of ${qty} confirmed` : 'Confirmed',
          detail: `Wanted by week ${so.requestedWeek}`,
          week: so.week,
        },
  );

  // Delivery (picking).
  if (dlv) {
    const picked = deliveries.reduce((s, d) => s + d.lines.reduce((a, l) => a + l.qty, 0), 0);
    steps.push({
      kind: 'delivery',
      status: picked < qty ? 'waiting' : 'done',
      docId: dlv.id,
      label: picked < qty ? `${picked} of ${qty} picked` : 'Picked',
      detail: deliveries.length > 1 ? `${deliveries.length} deliveries` : `Week ${dlv.week}`,
      week: dlv.week,
    });
  } else if (shippedQty(so) > 0) {
    // Automatic mode ships without separate delivery documents.
    steps.push({ kind: 'delivery', status: 'done', label: 'Picked by the warehouse' });
  } else if (cancelled) {
    steps.push({ kind: 'delivery', status: 'cancelled', label: 'Not needed' });
  } else {
    const late = state.week > so.requestedWeek;
    steps.push({ kind: 'delivery', status: late ? 'late' : 'pending', label: late ? 'Backorder' : 'Not yet', detail: late ? `Wanted week ${so.requestedWeek}` : undefined });
  }

  // Goods issue (the bikes leave).
  const shipped = shippedQty(so);
  if (shipped > 0) {
    const lastWeek = so.shipments?.[so.shipments.length - 1]?.week ?? so.shippedWeek ?? state.week;
    const late = lastWeek > so.requestedWeek;
    const full = shipped >= qty;
    steps.push({
      kind: 'goodsIssue',
      status: !full ? 'waiting' : late ? 'late' : 'done',
      docId: dlv?.goodsIssued ? dlv.id : undefined,
      label: !full ? `${shipped} of ${qty} shipped` : late ? `Shipped ${plural(lastWeek - so.requestedWeek, 'wk')} late` : 'Shipped on time',
      detail: `Week ${lastWeek}`,
      week: lastWeek,
    });
  } else if (dlv) {
    steps.push({ kind: 'goodsIssue', status: 'waiting', label: 'Waiting', detail: 'Post goods issue to ship' });
  } else {
    steps.push({ kind: 'goodsIssue', status: cancelled ? 'cancelled' : 'pending', label: cancelled ? 'Not shipped' : 'Not yet' });
  }

  // Proof of delivery and any claim.
  if (claim) {
    steps.push({
      kind: 'claim',
      status: claim.status === 'open' ? 'blocked' : claim.status === 'approved' ? 'waiting' : 'done',
      docId: credit?.id ?? claim.id,
      label:
        claim.status === 'open'
          ? `${claim.claimedQty} ${claim.reason} claimed`
          : claim.status === 'rejected'
            ? 'Claim rejected'
            : credit
              ? `Credited $${Math.round(credit.total).toLocaleString('en-US')}`
              : 'Credit to bill',
      detail: claim.status === 'open' ? 'Check the proof of delivery' : undefined,
      week: claim.week,
    });
  } else if (dlv?.pod) {
    const dev = podDeviation(dlv);
    const off = dev.short + dev.damaged + dev.over;
    steps.push({
      kind: 'claim',
      status: off ? 'problem' : 'done',
      label: off ? 'POD differs' : 'Signed in full',
      detail: `Proof of delivery, week ${dlv.pod.week}`,
      week: dlv.pod.week,
    });
  } else {
    steps.push({ kind: 'claim', status: cancelled ? 'cancelled' : 'pending', label: dlv?.goodsIssued ? 'Awaiting signature' : 'Not yet' });
  }

  // Billing and payment.
  const manual = state.config.manualOrderToCash || deliveries.length > 0;
  if (invoice) {
    steps.push({
      kind: 'billing',
      status: 'done',
      docId: invoice.id,
      label: 'Billed',
      detail: `$${Math.round(invoice.total).toLocaleString('en-US')}, due week ${invoice.dueWeek}`,
      week: invoice.week,
    });
    steps.push(
      invoice.cleared
        ? { kind: 'customerPayment', status: 'done', label: 'Paid', detail: `Week ${invoice.clearedWeek}`, week: invoice.clearedWeek }
        : state.week > invoice.dueWeek
          ? { kind: 'customerPayment', status: 'late', label: 'Overdue', detail: `Due week ${invoice.dueWeek}` }
          : { kind: 'customerPayment', status: 'waiting', label: `Due week ${invoice.dueWeek}` },
    );
  } else if (manual) {
    steps.push({
      kind: 'billing',
      status: cancelled ? 'cancelled' : dlv?.goodsIssued ? 'waiting' : 'pending',
      label: cancelled ? 'Not billed' : dlv?.goodsIssued ? 'Ready to bill' : 'Not yet',
    });
    steps.push({ kind: 'customerPayment', status: cancelled ? 'cancelled' : 'pending', label: cancelled ? 'Nothing owed' : 'Not yet' });
  } else {
    // Automatic mode bills and collects as it ships.
    steps.push({ kind: 'billing', status: shipped ? 'done' : cancelled ? 'cancelled' : 'pending', label: shipped ? 'Billed on shipping' : cancelled ? 'Not billed' : 'Not yet' });
    steps.push({ kind: 'customerPayment', status: shipped ? 'done' : cancelled ? 'cancelled' : 'pending', label: shipped ? 'Paid' : cancelled ? 'Nothing owed' : 'Not yet' });
  }

  const finished = cancelled || steps.every((s) => s.status === 'done' || s.status === 'problem' || s.status === 'late');
  return {
    soId: so.id,
    customerId: so.customerId,
    customerName: customerName(state, so.customerId),
    summary: so.lines.map((l) => `${l.qty} × ${nameOf(l.materialId)}`).join(', '),
    finished,
    steps,
  };
}

/** One flow per sales order, newest first. */
export function buildSalesFlows(state: SimState): SalesFlow[] {
  return [...state.docs.salesOrders]
    .reverse()
    .map((o) => buildSalesFlow(state, o.id))
    .filter((f): f is SalesFlow => !!f);
}
