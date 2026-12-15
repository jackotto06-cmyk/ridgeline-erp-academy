// Workbench labs: set up the simulation for a lab and decide which tasks are done.
// Tasks are checked against the simulation state, not against clicks, so any
// valid path through the Workbench counts.

import { advanceWeeks, capacityPlan, createInitialState, hasView, type ScenarioSpec, type SimState } from '../engine';
import type { Lab, LabCheck } from '../content/schema';

export function createLabState(lab: Lab, scenario: ScenarioSpec, master: SimState['master']): SimState {
  const start = createInitialState(master, scenario);
  return lab.startWeeks > 0 ? advanceWeeks(start, lab.startWeeks).state : start;
}

export function isCheckMet(state: SimState, opened: readonly string[], check: LabCheck): boolean {
  const { docs } = state;
  switch (check.kind) {
    case 'requisition':
      return docs.prs.some((pr) =>
        pr.lines.some((l) => (!check.materialId || l.materialId === check.materialId) && l.qty >= (check.minQty ?? 1)) &&
        (!check.status || check.status.includes(pr.status)),
      );
    case 'po':
      return docs.pos.some(
        (po) =>
          po.status !== 'cancelled' &&
          (!check.vendorId || po.vendorId === check.vendorId) &&
          (!check.withRequisition || !!po.prId) &&
          po.lines.some((l) => (!check.materialId || l.materialId === check.materialId) && l.qty >= (check.minQty ?? 1)),
      );
    case 'receipt':
      return docs.receipts.some(
        (gr) =>
          (!check.materialId || gr.lines.some((l) => l.materialId === check.materialId)) &&
          (!check.stockType || (gr.stockType ?? 'unrestricted') === check.stockType),
      );
    case 'invoice':
      return docs.invoices.some(
        (inv) =>
          (!check.vendorId || inv.vendorId === check.vendorId) &&
          (check.posted === undefined || (inv.posted !== false) === check.posted) &&
          (!check.status || check.status.includes(inv.matchStatus)) &&
          (check.disputed === undefined || (inv.disputedWeek !== undefined) === check.disputed) &&
          (check.paid === undefined || inv.paid === check.paid),
      );
    case 'opened':
      return opened.includes(check.app);
    case 'salesOrder':
      return docs.salesOrders.some(
        (so) =>
          so.status !== 'cancelled' &&
          so.week >= startOf(state) &&
          (!check.customerId || so.customerId === check.customerId) &&
          so.lines.some((l) => (!check.materialId || l.materialId === check.materialId) && l.qty >= (check.minQty ?? 1)),
      );
    case 'delivery': {
      const matching = (docs.deliveries ?? []).filter(
        (d) =>
          (!check.customerId || d.customerId === check.customerId) &&
          (check.goodsIssued === undefined || d.goodsIssued === check.goodsIssued),
      );
      const units = matching.reduce((s, d) => s + d.lines.reduce((a, l) => a + l.qty, 0), 0);
      return matching.length > 0 && units >= (check.minQty ?? 1);
    }
    case 'billing':
      return (docs.bills ?? []).some(
        (b) =>
          b.kind === check.billKind &&
          // Documents that came with the scenario count only when the task is about their payment.
          (check.cleared !== undefined || b.week >= startOf(state)) &&
          (!check.customerId || b.customerId === check.customerId) &&
          (check.cleared === undefined || b.cleared === check.cleared),
      );
    case 'claim':
      return (docs.claims ?? []).some(
        (c) =>
          (!check.customerId || c.customerId === check.customerId) &&
          (!check.status || check.status.includes(c.status)) &&
          (check.approvedQty === undefined || c.approvedQty === check.approvedQty),
      );
    case 'stock': {
      const rec = state.inventory[check.materialId];
      const qty = !rec ? 0 : check.stockType === 'unrestricted' ? rec.onHand : check.stockType === 'quality' ? rec.quality ?? 0 : rec.blocked ?? 0;
      return qty >= (check.min ?? 0) && qty <= (check.max ?? Infinity);
    }
    case 'material': {
      const m = state.master.materials.find((x) => x.id === check.materialId);
      return (
        !!m &&
        (!check.views || check.views.every((v) => hasView(m, v))) &&
        (!check.materialType || m.type === check.materialType) &&
        (!check.mrpType || (m.mrpType ?? 'PD') === check.mrpType) &&
        (check.minSafetyStock === undefined || (m.safetyStock ?? 0) >= check.minSafetyStock) &&
        (check.minReorderPoint === undefined || (m.reorderPoint ?? 0) >= check.minReorderPoint) &&
        (check.minStandardCost === undefined || m.standardCost >= check.minStandardCost)
      );
    }
    case 'vendor':
      return state.master.vendors.some(
        (v) =>
          (!check.vendorId || v.id === check.vendorId) &&
          (!check.created || v.createdWeek !== undefined) &&
          (check.leadTimeWeeks === undefined || v.leadTimeWeeks === check.leadTimeWeeks) &&
          (!check.sellsMaterialId || v.prices[check.sellsMaterialId] !== undefined) &&
          (!check.paymentTerms || v.paymentTerms === check.paymentTerms),
      );
    case 'mrpRun':
      return (state.mrpRuns ?? []).some((r) => !check.materialId || r.scope === 'all' || r.scope === check.materialId);
    case 'plannedOrder':
      return (state.docs.plannedOrders ?? []).some(
        (p) =>
          (!check.materialId || p.materialId === check.materialId) &&
          (!check.status || check.status.includes(p.status)) &&
          (!check.planKind || p.kind === check.planKind),
      );
    case 'productionOrder':
      return (docs.productionOrders ?? []).some(
        (p) =>
          (!check.materialId || p.materialId === check.materialId) &&
          (!check.status || check.status.includes(p.status)) &&
          p.qty >= (check.minQty ?? 1) &&
          (!check.fromPlannedOrder || !!p.plannedOrderId) &&
          (check.dueBy === undefined || p.dueWeek <= check.dueBy) &&
          (check.startBy === undefined || p.startWeek <= check.startBy),
      );
    case 'schedule': {
      const plan = capacityPlan(state);
      return plan.orders.length > 0 && plan.orders.every((o) => !o.late);
    }
    case 'overtime': {
      const units = state.config.overtimeUnits ?? 0;
      return units >= (check.min ?? 1) && (check.max === undefined || units <= check.max);
    }
    case 'movement': {
      const matching = (docs.movements ?? []).filter(
        (m) =>
          (!check.materialId || m.materialId === check.materialId) &&
          (!check.from || m.from === check.from) &&
          (!check.to || (m.to ?? 'scrap') === check.to),
      );
      return matching.length > 0 && matching.reduce((s, m) => s + m.qty, 0) >= (check.minQty ?? 1);
    }
  }
}

/** The week the lab began. Documents dated earlier came with the scenario. */
function startOf(state: SimState): number {
  return state.kpiHistory[0]?.week ?? state.week;
}

export type LabResult = {
  done: Record<string, boolean>;
  doneCount: number;
  complete: boolean;
  /** 0-100, only meaningful once complete. */
  points: number;
  penalties: { text: string; points: number; count: number }[];
  passed: boolean;
};

export function evaluateLab(lab: Lab, state: SimState, opened: readonly string[]): LabResult {
  const done = Object.fromEntries(lab.tasks.map((t) => [t.id, isCheckMet(state, opened, t.done)]));
  const doneCount = Object.values(done).filter(Boolean).length;
  const complete = doneCount === lab.tasks.length;
  const penalties = lab.penalties
    .map((p) => ({ text: p.text, points: p.points, count: state.audit[p.audit] ?? 0 }))
    .filter((p) => p.count > 0);
  const lost = penalties.reduce((s, p) => s + p.points * p.count, 0);
  const points = Math.max(0, Math.round((100 * doneCount) / lab.tasks.length) - lost);
  return { done, doneCount, complete, points, penalties, passed: complete && points >= lab.passAt };
}
