import { describe, expect, it } from 'vitest';
import { activities, crossCheck, getScenario, lessonChecks, lessons, masterData, modules } from './loader';
import { applyAction, advanceWeek, advanceWeeks, createInitialState, DEFAULT_CONFIG, eoq, explainRun, onOrder, threeWayMatch } from '../engine';
import type { LessonCheck } from './schema';
import type { ScenarioSpec } from '../engine';
import { scoreOrder, scoreRun } from './scoring';

describe('content files', () => {
  it('all load and validate', () => {
    expect(modules).toHaveLength(6);
    expect(lessons.size).toBeGreaterThanOrEqual(4);
    expect(activities.size).toBeGreaterThanOrEqual(4);
  });

  it('every reference points at something that exists', () => {
    expect(crossCheck()).toEqual([]);
  });

  it('exception-hunt answer keys agree with the engine 3-way match', () => {
    for (const a of activities.values()) {
      if (a.type !== 'exception-hunt') continue;
      for (const c of a.cases) {
        const received = c.receipt
          ? Object.fromEntries(c.receipt.lines.map((l) => [l.materialId, l.qtyReceived]))
          : null;
        expect(threeWayMatch(c.po, received, c.invoice, a.priceTolerance).status, `${a.id}/${c.id}`).toBe(c.answer);
      }
    }
  });

  it('lesson quick-check answer keys agree with the engine', () => {
    const check = (id: string): LessonCheck => {
      const found = lessonChecks.get(id);
      if (!found) throw new Error(`missing check ${id}`);
      return found.check;
    };
    const tol = DEFAULT_CONFIG.priceTolerance;
    const po = (price: number, qty = 50) => ({ lines: [{ materialId: 'WHL-SET', qty, unitPrice: price }] });

    // Price tolerance: $71.50 against $70 is blocked, and the $71.20 the explanation mentions passes.
    const price = check('p2p-3wm-price-tolerance');
    expect(price.kind).toBe('choice');
    expect(threeWayMatch(po(70), { 'WHL-SET': 50 }, po(71.5), tol).status).toBe('price_variance');
    expect(threeWayMatch(po(70), { 'WHL-SET': 50 }, po(71.2), tol).status).toBe('matched');
    if (price.kind === 'choice') expect(price.options[price.answer]).toMatch(/price variance/);

    // Payable amount on a short receipt.
    const frames = { lines: [{ materialId: 'FRM-CITY', qty: 50, unitPrice: 120 }] };
    expect(threeWayMatch(frames, { 'FRM-CITY': 46 }, frames, tol).payableAmount).toBe(check('p2p-3wm-payable-amount').answer);

    // Late fee uses the game's rate.
    expect(2000 * DEFAULT_CONFIG.lateFeeRate).toBe(check('p2p-pay-late-fee').answer);

    // EOQ and holding cost use the engine's formula and rate.
    expect(eoq(1300, 50, 13)).toBe(check('plan-eoq-calc').answer);
    expect(20 * 80 * DEFAULT_CONFIG.holdingRatePerWeek).toBeCloseTo(check('plan-ss-cost').answer as number, 6);
  });

  it('every scenario-decision option runs in the engine without errors', () => {
    for (const a of activities.values()) {
      if (a.type !== 'scenario-decision') continue;
      for (const o of a.options) {
        let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
        for (const act of o.actions) {
          const r = applyAction(s, act);
          expect(r.error, `${a.id}/${o.id}`).toBeUndefined();
          s = r.state;
        }
        expect(advanceWeeks(s, a.simulateWeeks).state.kpiHistory).toHaveLength(a.simulateWeeks);
      }
    }
  });

  it('the late-frames outcomes match what the feedback text claims', () => {
    const a = activities.get('p2p-late-frames');
    if (a?.type !== 'scenario-decision') throw new Error('missing');
    const otif = (id: string) => {
      let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
      for (const act of a.options.find((o) => o.id === id)!.actions) s = applyAction(s, act).state;
      const h = advanceWeeks(s, a.simulateWeeks).state.kpiHistory;
      const due = h.reduce((t, k) => t + k.ordersDue, 0);
      return h.reduce((t, k) => t + k.ordersOnTimeInFull, 0) / due;
    };
    expect(otif('expedite')).toBe(1);
    expect(otif('switch')).toBe(1);
    expect(otif('short')).toBe(0.75);
  });

  it('every run-the-business target has a debrief tip', () => {
    for (const a of activities.values()) {
      if (a.type !== 'run-the-business') continue;
      const tipped = new Set(a.debrief?.tips.map((t) => t.kpi));
      for (const t of a.kpiTargets) expect(tipped.has(t.kpi), `${a.id}: no tip for ${t.kpi}`).toBe(true);
    }
  });

  it('the late-frames debrief traces the missed order to the late Coastal PO', () => {
    const a = activities.get('p2p-late-frames');
    if (a?.type !== 'scenario-decision') throw new Error('missing');
    const outcome = (id: string) => {
      let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
      for (const act of a.options.find((o) => o.id === id)!.actions) s = applyAction(s, act).state;
      return advanceWeeks(s, a.simulateWeeks).state;
    };
    const late = explainRun(outcome('short')).filter((c) => c.kpis.includes('otif'));
    expect(late).toHaveLength(1);
    expect(late[0].poId).toBe('PO-4471');
    expect(late[0].fix).toBe('react-to-late');
    expect(explainRun(outcome('switch')).filter((c) => c.kpis.includes('otif'))).toEqual([]);
  });

  it('a do-nothing purchasing round gets a debrief for its missed targets', () => {
    const a = activities.get('p2p-run-purchasing');
    if (a?.type !== 'run-the-business') throw new Error('missing');
    const s = advanceWeeks(createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec), a.weeks).state;
    const chains = explainRun(s);
    const missed = scoreRun(a, s).results.filter((r) => !r.met).map((r) => r.kpi);
    expect(missed).toContain('otif');
    expect(chains.some((c) => c.kpis.includes('otif'))).toBe(true);
    for (const c of chains) {
      expect(c.links.at(-1)!.role).toBe('decision');
      expect(c.retryWeek).toBeGreaterThanOrEqual(1);
      expect(c.retryWeek).toBeLessThanOrEqual(a.weeks);
    }
  });

  it('a run with no decisions fails the purchasing round', () => {
    const a = activities.get('p2p-run-purchasing');
    if (a?.type !== 'run-the-business') throw new Error('missing');
    const s = advanceWeeks(createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec), a.weeks).state;
    expect(scoreRun(a, s).points).toBeLessThan(a.scoring.passAt);
  });

  it('scores process ordering by position', () => {
    expect(scoreOrder(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'], 100)).toBe(100);
    expect(scoreOrder(['b', 'a', 'c', 'd'], ['a', 'b', 'c', 'd'], 100)).toBe(50);
  });
});

describe('purchasing round balance', () => {
  it('a disciplined buyer passes: requisitions, receipts, matched payments, disputes', () => {
    const a = activities.get('p2p-run-purchasing');
    if (a?.type !== 'run-the-business') throw new Error('missing');
    let s = createInitialState(masterData, getScenario(a.scenarioId) as ScenarioSpec);
    const go = (act: Parameters<typeof applyAction>[1]) => {
      const r = applyAction(s, act);
      expect(r.error).toBeUndefined();
      s = r.state;
    };
    const sources: [string, string][] = [['FRM-CITY', 'V-SUMMIT'], ['WHL-SET', 'V-APEX'], ['DRV-KIT', 'V-APEX']];
    for (let w = 0; w < a.weeks; w++) {
      for (const sh of s.docs.shipments.filter((x) => !x.received)) go({ type: 'postGoodsReceipt', shipmentId: sh.id });
      const incoming = onOrder(s);
      for (const [m, v] of sources) {
        const position = s.inventory[m].onHand + (incoming[m] ?? 0);
        if (position < 25) {
          go({ type: 'createRequisition', lines: [{ materialId: m, qty: 40 - position }] });
          const prId = s.docs.prs.at(-1)!.id;
          go({ type: 'approveRequisition', prId });
          go({ type: 'createPurchaseOrder', vendorId: v, prId, lines: [{ materialId: m, qty: 40 - position }] });
        }
      }
      for (const inv of s.docs.invoices.filter((i) => !i.paid)) {
        if (inv.matchStatus === 'matched') go({ type: 'payInvoice', invoiceId: inv.id });
        else if (inv.matchStatus === 'price_variance' || inv.matchStatus === 'qty_variance') go({ type: 'disputeInvoice', invoiceId: inv.id });
      }
      s = advanceWeek(s).state;
    }
    expect(scoreRun(a, s).points).toBe(100);
  });
});
