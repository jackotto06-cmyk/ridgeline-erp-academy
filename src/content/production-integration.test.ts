// Modules 5 and 6: the decisions play out the way their feedback says, and the rounds
// can be passed with good habits and failed without them.

import { describe, expect, it } from 'vitest';
import { activities, getScenario, masterData } from './loader';
import { scoreRun } from './scoring';
import {
  advanceWeek,
  applyAction,
  createInitialState,
  expectedGood,
  explainRun,
  onOrder,
  qtyForYield,
  type Action,
  type ScenarioSpec,
  type SimState,
} from '../engine';
import { simulateDecision } from '../ui/sim/simulate';

const go = (s: SimState, a: Action) => {
  const r = applyAction(s, a);
  if (r.error) throw new Error(r.error);
  return r.state;
};

function decision(id: string) {
  const a = activities.get(id);
  if (a?.type !== 'scenario-decision') throw new Error(`missing ${id}`);
  const outcome = (optionId: string) => simulateDecision(a.scenarioId, a.options.find((o) => o.id === optionId)!.actions, a.simulateWeeks);
  return { a, outcome };
}

function round(id: string) {
  const a = activities.get(id);
  if (a?.type !== 'run-the-business') throw new Error(`missing ${id}`);
  const play = (turn: (s: SimState) => SimState) => {
    let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
    for (let i = 0; i < a.weeks; i++) {
      s = turn(s);
      for (const act of s.actionLog ?? []) expect(a.allowedActions?.includes(act.action.type), act.action.type).toBe(true);
      s = advanceWeek(s).state;
    }
    return scoreRun(a, s);
  };
  return { a, play };
}

/** Units customers still want by the end of a week. */
const dueBy = (s: SimState, week: number) =>
  s.docs.salesOrders.filter((o) => o.status === 'open' && o.requestedWeek <= week).reduce((t, o) => t + o.lines[0].qty - (o.shippedQty ?? 0), 0);

/** A good planner: cover what is due this week and next, sized for scrap, starting now. */
function planProduction(s: SimState): SimState {
  const supply = s.inventory['BIKE-CITY'].onHand + s.docs.productionOrders.reduce((t, p) => t + expectedGood(s, p), 0);
  const need = dueBy(s, s.week + 1) - supply;
  if (need <= 0) return s;
  return go(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: qtyForYield(s, need), startWeek: s.week, dueWeek: s.week + 1, release: true });
}

const missed = (r: { results: { kpi: string; met: boolean }[] }) => r.results.filter((x) => !x.met).map((x) => x.kpi);

describe("Module 5: Metro's big week", () => {
  const { outcome } = decision('prod-busy-week');

  it('building each order in its own week misses two orders', () => {
    const r = outcome('due-week');
    expect(r.summary.otif).toBe(0.5);
    expect(r.state.docs.salesOrders.map((o) => o.shippedWeek)).toEqual([1, 2, 4, 5]);
  });

  it('overtime costs $400 and still misses Metro', () => {
    const r = outcome('overtime');
    expect(r.summary.otif).toBe(0.75);
    expect(r.state.finance.ledger.filter((e) => e.category === 'overtime').map((e) => e.amount)).toEqual([-400]);
  });

  it('building ahead ships everything on time and is the cheapest to run', () => {
    const best = outcome('build-ahead');
    expect(best.summary.otif).toBe(1);
    expect(Math.round(best.operatingCost)).toBe(233);
    expect(best.operatingCost).toBeLessThan(outcome('due-week').operatingCost);
  });

  it('the debrief blames capacity for the missed orders', () => {
    const chains = explainRun(outcome('due-week').state).filter((c) => c.kpis.includes('otif'));
    expect(chains.map((c) => c.fix)).toContain('add-capacity');
  });
});

describe('Module 5: shop floor round', () => {
  const { play } = round('prod-shop-floor-round');

  it('fails when nothing is released', () => {
    expect(play((s) => s).points).toBeLessThan(30);
  });

  it('passes in full when every week is covered a week ahead, sized for scrap', () => {
    expect(play(planProduction).points).toBe(100);
  });

  it('loses the overtime target when overtime is left on all round', () => {
    const r = play((s) => planProduction(s.config.overtimeUnits ? s : go(s, { type: 'setOvertime', units: 10 })));
    expect(missed(r)).toContain('overtimeCost');
  });

  it('loses the profit target when the shop runs flat out from week 1', () => {
    const r = play((s) => (s.week === 1 ? go(s, { type: 'createProductionOrder', materialId: 'BIKE-CITY', qty: 180, release: true }) : s));
    expect(missed(r)).toEqual(['profit']);
  });
});

describe("Module 6: why Metro's order is at risk", () => {
  const { outcome } = decision('int-why-late');

  it('overtime is never used and the order still misses', () => {
    const r = outcome('overtime');
    expect(r.summary.otif).toBe(0);
    expect(r.state.finance.ledger.some((e) => e.category === 'overtime')).toBe(false);
  });

  it('the overtime debrief traces the miss to the late Coastal PO', () => {
    const chains = explainRun(outcome('overtime').state).filter((c) => c.kpis.includes('otif'));
    expect(chains).toHaveLength(1);
    expect(chains[0].poId).toBe('PO-4601');
    expect(chains[0].fix).toBe('react-to-late');
  });

  it('expediting and buying from Summit both ship on time; expediting is cheaper', () => {
    const exp = outcome('expedite');
    const summit = outcome('summit');
    expect(exp.summary.otif).toBe(1);
    expect(summit.summary.otif).toBe(1);
    expect(exp.decisionCost).toBe(936);
    expect(summit.decisionCost).toBe(2160);
  });

  it('a partial shipment fails OTIF with 40% fill', () => {
    const r = outcome('partial');
    expect(r.summary.otif).toBe(0);
    expect(r.summary.fillRate).toBeCloseTo(0.4);
  });
});

describe('Module 6: end-to-end capstone', () => {
  const { play } = round('int-capstone');

  /** Every clean habit: receive, check invoices, buy through requisitions, react to late POs, plan production. */
  const goodHabits = (react: boolean) => (s: SimState) => {
    const W = s.week;
    for (const sh of s.docs.shipments.filter((x) => !x.received)) s = go(s, { type: 'postGoodsReceipt', shipmentId: sh.id });
    if (react) {
      for (const po of s.docs.pos.filter((p) => p.status === 'open' && p.expectedWeek > p.dueWeek && p.expectedWeek > W + 1)) {
        s = go(s, { type: 'expeditePurchaseOrder', poId: po.id });
      }
    }
    for (const inv of s.docs.invoices.filter((i) => !i.paid)) {
      if (inv.matchStatus === 'price_variance' || inv.matchStatus === 'qty_variance') s = go(s, { type: 'disputeInvoice', invoiceId: inv.id });
      else if (inv.matchStatus === 'matched' && (inv.dueWeek <= W + 1 || (inv.discountWeek ?? 0) >= W)) s = go(s, { type: 'payInvoice', invoiceId: inv.id });
    }
    for (const [m, v, lead] of [['FRM-CITY', 'V-SUMMIT', 2], ['WHL-SET', 'V-APEX', 1], ['DRV-KIT', 'V-APEX', 1]] as const) {
      if (s.inventory[m].onHand + (onOrder(s)[m] ?? 0) >= (lead + 1) * 26 + 10) continue;
      s = go(s, { type: 'createRequisition', lines: [{ materialId: m, qty: 60 }] });
      const prId = s.docs.prs.at(-1)!.id;
      s = go(s, { type: 'approveRequisition', prId });
      s = go(s, { type: 'createPurchaseOrder', vendorId: v, prId, lines: [{ materialId: m, qty: 60 }] });
    }
    return planProduction(s);
  };

  it('fails when nobody runs the company', () => {
    expect(play((s) => s).points).toBeLessThan(30);
  });

  it('passes in full with every habit from Modules 2 to 5', () => {
    expect(play(goodHabits(true)).points).toBe(100);
  });

  it('misses OTIF when Coastal’s late frames are left to arrive late', () => {
    expect(missed(play(goodHabits(false)))).toEqual(['otif']);
  });
});
