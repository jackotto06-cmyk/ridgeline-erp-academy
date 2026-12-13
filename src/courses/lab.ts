// Workbench labs: set up the simulation for a lab and decide which tasks are done.
// Tasks are checked against the simulation state, not against clicks, so any
// valid path through the Workbench counts.

import { advanceWeeks, createInitialState, type ScenarioSpec, type SimState } from '../engine';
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
      return docs.receipts.some((gr) => !check.materialId || gr.lines.some((l) => l.materialId === check.materialId));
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
  }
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
    .map((p) => ({ text: p.text, points: p.points, count: state.audit[p.audit] }))
    .filter((p) => p.count > 0);
  const lost = penalties.reduce((s, p) => s + p.points * p.count, 0);
  const points = Math.max(0, Math.round((100 * doneCount) / lab.tasks.length) - lost);
  return { done, doneCount, complete, points, penalties, passed: complete && points >= lab.passAt };
}
