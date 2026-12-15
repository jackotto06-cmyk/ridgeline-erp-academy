import { useMemo, useState } from 'react';
import type { ScenarioDecisionActivity } from '../../content/schema';
import { Badge, Card } from '../components/ui';
import { Md } from '../components/Md';
import { money, pct } from '../components/format';
import { simulateDecision, type OptionOutcome } from '../sim/simulate';
import { EventList } from '../sim/EventList';
import { ResultBanner, type ActivityProps } from '../screens/ActivityScreen';
import { DecisionDebrief } from '../sim/DebriefPanel';
import { explainRun } from '../../engine';

export function ScenarioDecision({ activity, onDone, onContinue, continueLabel }: ActivityProps<ScenarioDecisionActivity>) {
  const [choice, setChoice] = useState<string | null>(null);
  const outcomes = useMemo(() => {
    const map = new Map<string, OptionOutcome>();
    for (const o of activity.options) map.set(o.id, simulateDecision(activity.scenarioId, o.actions, activity.simulateWeeks));
    return map;
  }, [activity]);
  // An order-sizing decision is judged on ordering and holding cost, not on extra spend.
  const sizing = [...outcomes.values()].some((o) => o.state.finance.ledger.some((e) => e.category === 'ordering'));
  // A shop-floor decision is judged on everything it costs to run: overtime, scrap, holding and rush fees.
  const shopFloor = !sizing && [...outcomes.values()].some((o) => o.state.config.productionOrders);
  const costOf = (o: OptionOutcome) => (sizing ? o.stockingCost : shopFloor ? o.operatingCost : o.decisionCost);

  const chosen = activity.options.find((o) => o.id === choice);
  const outcome = choice ? outcomes.get(choice)! : null;
  // Only customer-service chains: the decision here is about the late shipment.
  const chains = outcome ? explainRun(outcome.state).filter((c) => c.kpis.includes('otif') || c.kpis.includes('lostOrders')) : [];
  const bestOther = chosen
    ? activity.options.filter((o) => o.id !== chosen.id && o.points > chosen.points).sort((a, b) => b.points - a.points)[0]
    : undefined;
  const bestOutcome = bestOther ? outcomes.get(bestOther.id)! : undefined;

  const choose = (id: string) => {
    setChoice(id);
    onDone(activity.options.find((o) => o.id === id)!.points);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <h2 className="mb-3 text-lg font-medium">The situation</h2>
          <Md text={activity.situation} />
        </Card>
        <div>
          <h2 className="mb-3 text-lg font-medium">{activity.prompt}</h2>
          <div className="space-y-3">
            {activity.options.map((o) => {
              const isChosen = o.id === choice;
              return (
                <button
                  key={o.id}
                  type="button"
                  disabled={choice !== null}
                  onClick={() => choose(o.id)}
                  className={`block w-full rounded-xl border p-4 text-left transition-colors ${
                    isChosen ? 'border-pine-500 bg-pine-50 ring-2 ring-pine-500' : 'border-line bg-surface enabled:hover:border-pine-500'
                  } disabled:cursor-default`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{o.label}</span>
                    {isChosen && <Badge tone="brand">Your choice</Badge>}
                  </div>
                  <div className="mt-1 text-base text-muted">{o.description}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {chosen && outcome && (
        <>
          <div className="rounded-2xl border border-pine-500/30 bg-[radial-gradient(100%_120%_at_0%_0%,#14533f_0%,#0d1a16_60%)] p-6 text-white shadow-[0_0_60px_-20px_rgb(62_207_142/0.5)]">
            <div className="mb-1 text-lime">What happened next</div>
            <h2 className="text-2xl font-medium">The simulation ran {activity.simulateWeeks} weeks</h2>
            <p className="mt-3 max-w-3xl text-white/90">{chosen.feedback}</p>
          </div>

          <DecisionDebrief
            state={outcome.state}
            chains={chains}
            best={
              bestOther && bestOutcome
                ? {
                    label: bestOther.label,
                    otif: pct(bestOutcome.summary.otif),
                    cost: money(costOf(bestOutcome)),
                    costLabel: sizing ? 'ordering and holding cost' : shopFloor ? 'cost to run' : undefined,
                    lost: bestOutcome.summary.lostOrders,
                    points: bestOther.points,
                  }
                : undefined
            }
            tip={activity.debrief}
          />

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Card>
              <h3 className="mb-4 text-lg font-medium">Week by week</h3>
              <EventList events={outcome.events} hideRoutine />
            </Card>
            <Card>
              <h3 className="mb-1 text-lg font-medium">Every option, side by side</h3>
              <p className="mb-4 text-base text-muted">Same weeks, same customer demand. Only the decision changes.</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-base">
                  <thead>
                    <tr className="border-b border-line text-left text-sm text-muted">
                      <th className="py-2 font-medium">Option</th>
                      <th className="py-2 pl-3 text-right font-medium">OTIF</th>
                      <th className="py-2 pl-3 text-right font-medium">Fill rate</th>
                      <th className="py-2 pl-3 text-right font-medium">{sizing ? 'Ordering + holding' : shopFloor ? 'Cost to run' : 'Extra cost'}</th>
                      <th className="py-2 pl-3 text-right font-medium">Lost orders</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activity.options.map((o) => {
                      const r = outcomes.get(o.id)!;
                      return (
                        <tr key={o.id} className={`border-b border-line ${o.id === choice ? 'bg-pine-50 font-medium' : ''}`}>
                          <td className="py-2 pr-2">{o.label}</td>
                          <td className={`py-2 text-right tabular-nums ${(r.summary.otif ?? 1) < 0.9 ? 'text-[#ff8a75]' : ''}`}>{pct(r.summary.otif)}</td>
                          <td className="py-2 text-right tabular-nums">{pct(r.summary.fillRate)}</td>
                          <td className="py-2 text-right tabular-nums">{money(costOf(r))}</td>
                          <td className="py-2 text-right tabular-nums">{r.summary.lostOrders}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-sm text-muted">Fill rate = share of ordered units that shipped by the week they were wanted. {sizing
                  ? 'Ordering + holding = the fee for every purchase order placed plus the cost of holding stock, over the simulated weeks.'
                  : shopFloor
                    ? 'Cost to run = rush fees, overtime, scrapped parts and the cost of holding stock over the simulated weeks, plus any change in what you committed to spend on parts.'
                    : 'Extra cost = rush fees, credits given to customers, plus any change in what you committed to spend on parts.'}</p>
            </Card>
          </div>

          <ResultBanner
            points={chosen.points}
            max={activity.scoring.maxPoints}
            passAt={activity.scoring.passAt}
            onRetry={() => setChoice(null)}
            onContinue={onContinue}
            continueLabel={continueLabel}
          />
        </>
      )}
    </div>
  );
}
