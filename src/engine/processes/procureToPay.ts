// Procure-to-pay rules: payment terms and the 3-way match
// (purchase order vs. goods receipt vs. vendor invoice).

import type { MatchStatus, PaymentTerms, PurchaseOrder, SimState, VendorInvoice } from '../types';
import { getMaterial, round2 } from '../state';

export type TermsInWeeks = { dueInWeeks: number; discountInWeeks?: number; discountRate?: number };

/** Payment terms translated into simulation weeks (about 7 days each). */
export function termsInWeeks(terms: PaymentTerms): TermsInWeeks {
  switch (terms) {
    case 'NET15':
      return { dueInWeeks: 2 };
    case 'NET30':
      return { dueInWeeks: 4 };
    case '2/10NET30':
      return { dueInWeeks: 4, discountInWeeks: 1, discountRate: 0.02 };
  }
}

/** Good (undamaged) units received against a PO, per material. */
export function receivedGoodQty(state: SimState, poId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const gr of state.docs.receipts) {
    if (gr.poId !== poId) continue;
    for (const l of gr.lines) out[l.materialId] = (out[l.materialId] ?? 0) + l.qtyReceived;
  }
  return out;
}

export function damagedQty(state: SimState, poId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const gr of state.docs.receipts) {
    if (gr.poId !== poId) continue;
    for (const l of gr.lines) out[l.materialId] = (out[l.materialId] ?? 0) + l.qtyDamaged;
  }
  return out;
}

export type MatchResult = { status: MatchStatus; notes: string[]; payableAmount: number };

/**
 * Pure 3-way match logic, usable with plain documents (activities use it directly).
 * - No goods receipt yet: wait.
 * - A price outside tolerance: price variance.
 * - More units billed than were received in good condition: quantity variance.
 */
export function threeWayMatch(
  po: Pick<PurchaseOrder, 'lines'>,
  received: Record<string, number> | null,
  invoice: Pick<VendorInvoice, 'lines'>,
  priceTolerance: number,
  nameOf: (materialId: string) => string = (id) => id,
): MatchResult {
  if (received === null) {
    return { status: 'awaiting_receipt', notes: ['No goods receipt posted yet.'], payableAmount: 0 };
  }
  const notes: string[] = [];
  let priceIssue = false;
  let qtyIssue = false;
  let payable = 0;

  for (const line of invoice.lines) {
    const poLine = po.lines.find((l) => l.materialId === line.materialId);
    const name = nameOf(line.materialId);
    if (!poLine) {
      priceIssue = true;
      notes.push(`${name} is billed but is not on the purchase order.`);
      continue;
    }
    const diff = (line.unitPrice - poLine.unitPrice) / poLine.unitPrice;
    if (Math.abs(diff) > priceTolerance) {
      priceIssue = true;
      notes.push(
        `${name} billed at $${line.unitPrice.toFixed(2)} but the PO price is $${poLine.unitPrice.toFixed(2)}.`,
      );
    }
    const good = received[line.materialId] ?? 0;
    if (line.qty > good) {
      qtyIssue = true;
      notes.push(`${line.qty} ${name} billed but only ${good} received in good condition.`);
    }
    payable += Math.min(line.qty, good) * poLine.unitPrice;
  }

  const status: MatchStatus = priceIssue ? 'price_variance' : qtyIssue ? 'qty_variance' : 'matched';
  if (status === 'matched') notes.push('PO, goods receipt and invoice agree.');
  return { status, notes, payableAmount: round2(payable) };
}

/** Match an invoice that lives in the simulation state. */
export function matchInvoice(state: SimState, invoice: VendorInvoice): MatchResult {
  const po = state.docs.pos.find((p) => p.id === invoice.poId);
  if (!po) return { status: 'price_variance', notes: ['No purchase order found.'], payableAmount: 0 };
  const hasReceipt = state.docs.receipts.some((r) => r.poId === po.id);
  const result = threeWayMatch(
    po,
    hasReceipt ? receivedGoodQty(state, po.id) : null,
    invoice,
    state.config.priceTolerance,
    (id) => getMaterial(state, id).name.toLowerCase(),
  );
  if (invoice.matchStatus === 'disputed') {
    return { ...result, status: 'disputed', notes: ['Disputed with the vendor; a corrected invoice is on its way.'] };
  }
  return result;
}

/** Re-run the match for every unpaid invoice (after a goods receipt, for example). */
export function refreshMatches(state: SimState): void {
  for (const inv of state.docs.invoices) {
    if (inv.paid || inv.matchStatus === 'disputed') continue;
    const r = matchInvoice(state, inv);
    inv.matchStatus = r.status;
    inv.matchNotes = r.notes;
  }
}
