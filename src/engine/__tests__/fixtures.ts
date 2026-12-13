import master from '../../content/company/master.json';
import type { MasterData } from '../types';
import { createInitialState, type ScenarioSpec } from '../state';

export const MASTER = master as unknown as MasterData;

/** A quiet scenario: no random demand, perfect vendors, unless a test overrides it. */
export function makeState(overrides: Partial<ScenarioSpec> = {}) {
  return createInitialState(MASTER, {
    id: 'test',
    seed: 42,
    cash: 50000,
    inventory: { 'FRM-CITY': 10, 'WHL-SET': 10, 'DRV-KIT': 10, 'BIKE-CITY': 0 },
    config: { demand: [], weeklyOverhead: 0, holdingRatePerWeek: 0, finishedGoodsTarget: 0 },
    vendorOverrides: {
      'V-SUMMIT': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 0 },
      'V-COASTAL': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 0 },
      'V-APEX': { onTimeRate: 1, qualityRate: 1, invoiceErrorRate: 0 },
    },
    ...overrides,
  });
}
