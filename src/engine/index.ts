// Public API of the simulation engine. The UI imports from here only.
export * from './types';
export * from './actions';
export { applyAction } from './reducer';
export { advanceWeek, advanceWeeks } from './tick';
export { createInitialState, DEFAULT_CONFIG, getMaterial, getVendor, inventoryValue, onOrder, lineTotal } from './state';
export type { ScenarioSpec } from './state';
export { weeklyKpis, summarizeRun } from './kpis';
export type { RunSummary } from './kpis';
export { threeWayMatch, matchInvoice, termsInWeeks, receivedGoodQty, damagedQty } from './processes/procureToPay';
export { availabilityCheck, available } from './processes/orderToCash';
export { buildableFromParts, buildNeed } from './processes/production';
