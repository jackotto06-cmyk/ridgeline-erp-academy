import { applyAction } from '../reducer';
import type { Action } from '../actions';
import type { SimState } from '../types';

/** Apply an action and fail the test if the engine refuses it. */
export const run = (s: SimState, a: Action): SimState => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

/** Requisition, approval and PO in one go: the clean way to buy. */
export function buy(s: SimState, vendorId: string, materialId: string, qty: number): SimState {
  s = run(s, { type: 'createRequisition', lines: [{ materialId, qty }] });
  const prId = s.docs.prs.at(-1)!.id;
  s = run(s, { type: 'approveRequisition', prId });
  return run(s, { type: 'createPurchaseOrder', vendorId, prId, lines: [{ materialId, qty }] });
}

export function receiveAll(s: SimState): SimState {
  for (const sh of s.docs.shipments.filter((x) => !x.received)) s = run(s, { type: 'postGoodsReceipt', shipmentId: sh.id });
  return s;
}
