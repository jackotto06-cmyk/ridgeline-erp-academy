import { useState } from 'react';
import {
  advanceWeek,
  applyAction,
  buildDocFlows,
  buildableFromParts,
  explainRun,
  lineTotal,
  onOrder,
  leadTimeOf,
  planningOf,
  replayToWeek,
  sourceVendor,
  stockPosition,
  summarizeRun,
  type Action,
  type FlowStep,
  type SimEvent,
  type SimState,
} from '../../engine';
import type { RunTheBusinessActivity } from '../../content/schema';
import { scoreRun } from '../../content/scoring';
import { masterData } from '../../content/loader';
import { useProgress, type Prediction } from '../../progress/progressStore';
import { Badge, Button, Card, KpiTile } from '../components/ui';
import { money, money2, pct } from '../components/format';
import { MoneyLine, OtifBars } from '../components/WeeklyChart';
import { EventList } from '../sim/EventList';
import { DocFlowCard, DocFlowLegend, StatusIcon } from '../components/DocFlow';
import { RunDebrief } from '../sim/DebriefPanel';
import { startScenario } from '../sim/simulate';
import { ResultBanner, type ActivityProps } from '../screens/ActivityScreen';
import { Doc } from '../components/DocText';
import { ProductionPanel } from './ProductionPanel';

type Tab = 'overview' | 'production' | 'planning' | 'pipeline' | 'requisitions' | 'orders' | 'receiving' | 'invoices' | 'log';

const nameOf = (id: string) => masterData.materials.find((m) => m.id === id)?.name ?? id;
const vendorName = (s: SimState, id: string) => s.master.vendors.find((v) => v.id === id)?.name ?? id;
const customerName = (s: SimState, id: string) => s.master.customers.find((c) => c.id === id)?.name ?? id;
const PARTS = masterData.materials.filter((m) => m.type === 'raw');

export function RunTheBusiness({ activity, onDone, onContinue, continueLabel }: ActivityProps<RunTheBusinessActivity>) {
  const saved = useProgress((s) => s.activeRuns[activity.id]);
  const setActiveRun = useProgress((s) => s.setActiveRun);
  const saveRun = useProgress((s) => s.saveRun);
  const pending = useProgress((s) => s.predictions[activity.id]);
  const setPrediction = useProgress((s) => s.setPrediction);
  const [weekResult, setWeekResult] = useState<{ week: number; events: SimEvent[] } | null>(null);
  const [finished, setFinished] = useState<{ state: SimState; prediction?: Prediction } | null>(null);

  if (finished) {
    const log = finished.state.actionLog;
    return (
      <FinalResults
        activity={activity}
        state={finished.state}
        prediction={finished.prediction}
        pending={pending}
        onPredict={(p) => setPrediction(activity.id, p)}
        onRetry={() => setFinished(null)}
        onReplay={
          log
            ? (week) => {
                setActiveRun(activity.id, replayToWeek(startScenario(activity.scenarioId), log, week));
                setFinished(null);
                window.scrollTo({ top: 0 });
              }
            : undefined
        }
        onContinue={onContinue}
        continueLabel={continueLabel}
      />
    );
  }

  if (!saved) {
    return (
      <Briefing
        activity={activity}
        onStart={() => setActiveRun(activity.id, startScenario(activity.scenarioId))}
      />
    );
  }

  const endWeek = () => {
    const closing = saved.week;
    const r = advanceWeek(saved);
    if (r.state.kpiHistory.length >= activity.weeks) {
      const { points } = scoreRun(activity, r.state);
      onDone(points);
      saveRun({
        activityId: activity.id,
        finishedAt: new Date().toISOString(),
        points,
        prediction: pending,
        summary: summarizeRun(r.state.kpiHistory),
        kpiHistory: r.state.kpiHistory,
        audit: r.state.audit,
      });
      setActiveRun(activity.id, null);
      setPrediction(activity.id, null);
      setWeekResult(null);
      setFinished({ state: r.state, prediction: pending });
      window.scrollTo({ top: 0 });
      return;
    }
    setActiveRun(activity.id, r.state);
    setWeekResult({ week: closing, events: r.events });
    window.scrollTo({ top: 0 });
  };

  return (
    <Game
      activity={activity}
      state={saved}
      onChange={(s) => setActiveRun(activity.id, s)}
      onEndWeek={endWeek}
      onRestart={() => setActiveRun(activity.id, null)}
      weekResult={weekResult}
      onDismissResult={() => setWeekResult(null)}
    />
  );
}

function Briefing({ activity, onStart }: { activity: RunTheBusinessActivity; onStart: () => void }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Card>
        <h2 className="mb-3 text-xl font-medium">Your briefing</h2>
        <ul className="list-disc space-y-2 pl-5">
          {activity.briefing.map((b) => <li key={b}>{b}</li>)}
        </ul>
        <div className="mt-6">
          <Button onClick={onStart}>Start week 1</Button>
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-xl font-medium">How you are scored</h2>
        <ul className="space-y-2">
          {activity.kpiTargets.map((t) => (
            <li key={t.kpi} className="flex items-start justify-between gap-3">
              <span>{t.label}</span>
              <span className="shrink-0 text-sm tabular-nums text-muted">{t.points} pts</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-base text-muted">You need {activity.scoring.passAt} points to pass. Your game is saved if you leave.</p>
      </Card>
    </div>
  );
}

function Game({ activity, state, onChange, onEndWeek, onRestart, weekResult, onDismissResult }: {
  activity: RunTheBusinessActivity;
  state: SimState;
  onChange: (s: SimState) => void;
  onEndWeek: () => void;
  onRestart: () => void;
  weekResult: { week: number; events: SimEvent[] } | null;
  onDismissResult: () => void;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const weekNumber = state.kpiHistory.length + 1;
  const summary = summarizeRun(state.kpiHistory);

  const act = (action: Action) => {
    if (activity.allowedActions && !activity.allowedActions.includes(action.type)) {
      setMessage({ tone: 'bad', text: 'That action is not part of this round.' });
      return;
    }
    const r = applyAction(state, action);
    if (r.error) setMessage({ tone: 'bad', text: r.error });
    else {
      onChange(r.state);
      const last = r.events.at(-1);
      setMessage(last ? { tone: last.kind === 'bad' ? 'bad' : 'good', text: last.text } : null);
    }
  };

  const dock = state.docs.shipments.filter((s) => !s.received).length;
  const inbox = state.docs.invoices.filter((i) => !i.paid).length;
  const openPrs = state.docs.prs.filter((p) => p.status === 'open' || p.status === 'approved').length;
  const flows = buildDocFlows(state);
  const stuck = flows.filter((f) => !f.finished && f.steps.some((st) => st.status === 'late' || st.status === 'blocked')).length;
  const allowed = (t: Action['type']) => !activity.allowedActions || activity.allowedActions.includes(t);
  // Each round shows the tabs for the work it allows. A planning or production round lets the
  // system buy, so the buyer's tabs give way.
  const buying = allowed('createRequisition');
  const producing = allowed('createProductionOrder');
  const planning = allowed('setPlanningParams');
  const createdOrders = state.docs.productionOrders.filter((p) => p.status === 'created').length;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Stock and orders' },
    ...(producing ? [{ id: 'production' as Tab, label: 'Production', count: createdOrders }] : []),
    ...(planning ? [{ id: 'planning' as Tab, label: 'Planning settings' }] : []),
    ...(buying || planning ? [{ id: 'pipeline' as Tab, label: 'Pipeline', count: stuck }] : []),
    ...(buying ? [{ id: 'requisitions' as Tab, label: 'Requisitions', count: openPrs }] : []),
    ...(buying || planning ? [{ id: 'orders' as Tab, label: 'Purchase orders' }] : []),
    ...(buying ? [{ id: 'receiving' as Tab, label: 'Receiving dock', count: dock }] : []),
    ...(buying ? [{ id: 'invoices' as Tab, label: 'Invoices', count: inbox }] : []),
    { id: 'log', label: 'Event log' },
  ];

  return (
    <div className="space-y-5">
      {weekResult && (
        <div className="rounded-2xl border border-pine-500/30 bg-[radial-gradient(100%_120%_at_0%_0%,#14533f_0%,#0d1a16_60%)] p-6 text-white shadow-[0_0_60px_-20px_rgb(62_207_142/0.5)]">
          <div className="flex flex-wrap items-start gap-4">
            <div className="min-w-0 flex-1">
              <div className="text-lime">Week {weekResult.week - state.kpiHistory[0].week + 1} is done</div>
              <h2 className="text-2xl font-medium">Here is what your decisions caused</h2>
            </div>
            <Button className="!bg-lime !text-on-lime" onClick={onDismissResult}>Plan week {weekNumber}</Button>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="rounded-xl bg-surface p-4 text-ink">
              <EventList events={weekResult.events} />
            </div>
            <WeekKpis state={state} />
          </div>
        </div>
      )}

      <div className="sticky top-[60px] z-10 -mx-4 border-y border-line bg-surface/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="font-display text-lg font-medium">Week {weekNumber} of {activity.weeks}</div>
          <div className="text-base"><span className="text-muted">Cash</span> <span className="font-medium tabular-nums">{money(state.finance.cash)}</span></div>
          <div className="text-base"><span className="text-muted">OTIF so far</span> <span className="font-medium">{pct(summary.otif)}</span></div>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={() => setConfirmRestart(true)}>Restart</Button>
            <Button onClick={() => { setMessage(null); onEndWeek(); }}>End week {weekNumber}</Button>
          </div>
        </div>
        {confirmRestart && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-coral-50 p-3 text-base">
            <span>Restart from week 1? This round's progress will be lost.</span>
            <Button variant="danger" onClick={() => { setConfirmRestart(false); onRestart(); }}>Yes, restart</Button>
            <Button variant="ghost" onClick={() => setConfirmRestart(false)}>Keep playing</Button>
          </div>
        )}
      </div>

      {message && (
        <div role="status" className={`flex items-start gap-3 rounded-lg border p-3 text-base ${message.tone === 'bad' ? 'border-coral/40 bg-coral-50' : 'border-good/30 bg-good-50'}`}>
          <span className="flex-1">{message.text}</span>
          <button type="button" className="text-muted" onClick={() => setMessage(null)} aria-label="Dismiss"><StatusIcon status="cancelled" className="h-4 w-4" /></button>
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-base font-medium ${tab === t.id ? 'bg-pine-500/15 text-lime border border-pine-500/40' : 'bg-surface text-pine-700 border border-line hover:bg-pine-50'}`}
          >
            {t.label}
            {!!t.count && <span className={`rounded-full px-2 text-sm ${tab === t.id ? 'bg-lime text-on-lime' : 'bg-coral text-white'}`}>{t.count}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && <Overview state={state} />}
      {tab === 'production' && <ProductionPanel state={state} act={act} />}
      {tab === 'planning' && <Planning state={state} act={act} />}
      {tab === 'pipeline' && <Pipeline state={state} onOpen={setTab} />}
      {tab === 'requisitions' && <Requisitions state={state} act={act} />}
      {tab === 'orders' && <PurchaseOrders state={state} act={act} />}
      {tab === 'receiving' && <Receiving state={state} act={act} />}
      {tab === 'invoices' && <Invoices state={state} act={act} />}
      {tab === 'log' && (
        <Card><EventList events={[...state.events].reverse()} /></Card>
      )}
    </div>
  );
}

function WeekKpis({ state }: { state: SimState }) {
  const k = state.kpiHistory.at(-1);
  if (!k) return null;
  return (
    <div className="grid grid-cols-2 gap-2 text-ink">
      <KpiTile label="OTIF this week" value={pct(k.otif)} tone={k.otif === null ? 'neutral' : k.otif >= 0.9 ? 'good' : 'bad'} note={k.ordersDue ? `${k.ordersOnTimeInFull} of ${k.ordersDue} orders` : 'No orders due'} />
      <KpiTile label="Revenue" value={money(k.revenue)} />
      <KpiTile label="Total cost" value={money(k.totalCost)} />
      {k.production ? (
        <KpiTile
          label="Bikes built"
          value={String(k.production.good)}
          tone={k.production.behind ? 'bad' : 'neutral'}
          note={[k.production.scrap && `${k.production.scrap} scrapped`, k.production.overtime && `${k.production.overtime} on overtime`, k.production.behind && `${k.production.behind} behind`].filter(Boolean).join(', ') || `of ${k.production.capacity} capacity`}
        />
      ) : (
        <KpiTile label="Inventory value" value={money(k.inventoryValue)} />
      )}
    </div>
  );
}

// ---------- Panels ----------

function Overview({ state }: { state: SimState }) {
  const incoming = onOrder(state);
  const weeklyUse = state.config.demand.reduce((s, d) => s + d.meanPerWeek, 0);
  const open = state.docs.salesOrders.filter((o) => o.status === 'open').sort((a, b) => a.requestedWeek - b.requestedWeek);
  const bikes = state.inventory['BIKE-CITY']?.onHand ?? 0;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <Card>
        <h2 className="mb-1 text-lg font-medium">Parts</h2>
        <p className="mb-3 text-base text-muted">Customers order about {weeklyUse} bikes a week, so each part is used about {weeklyUse} a week.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] text-base">
            <thead>
              <tr className="border-b border-line text-left text-sm text-muted">
                <th className="py-2 font-medium">Part</th>
                <th className="py-2 text-right font-medium">On hand</th>
                <th className="py-2 text-right font-medium">On order</th>
                <th className="py-2 text-right font-medium">Weeks of cover</th>
              </tr>
            </thead>
            <tbody>
              {PARTS.map((m) => {
                const onHand = state.inventory[m.id]?.onHand ?? 0;
                const cover = weeklyUse ? (onHand + (incoming[m.id] ?? 0)) / weeklyUse : 0;
                return (
                  <tr key={m.id} className="border-b border-line">
                    <td className="py-2">{m.name}</td>
                    <td className="py-2 text-right tabular-nums">{onHand}</td>
                    <td className="py-2 text-right tabular-nums">{incoming[m.id] ?? 0}</td>
                    <td className="py-2 text-right">
                      <span className={`font-medium ${cover < 1 ? 'text-[#ff8a75]' : cover < 2 ? 'text-amber' : 'text-ink'}`}>{cover.toFixed(1)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">On order counts POs not yet received, including deliveries waiting on the dock</p>
      </Card>
      <Card>
        <h2 className="mb-1 text-lg font-medium">Customer orders</h2>
        <p className="mb-3 text-base text-muted">
          {bikes} finished bikes in stock. Parts on hand can build {buildableFromParts(state, 'BIKE-CITY')} more. Orders ship at the end of the week they are due.
        </p>
        {open.length ? (
          <ul className="divide-y divide-line">
            {open.map((o) => {
              const late = o.requestedWeek < state.week;
              const dueNow = o.requestedWeek === state.week;
              return (
                <li key={o.id} className="flex items-center gap-3 py-2 text-base">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{customerName(state, o.customerId)}</div>
                    <div className="text-sm text-muted"><Doc>{o.id}</Doc> · {o.lines[0].qty} bikes</div>
                  </div>
                  <Badge tone={late ? 'bad' : dueNow ? 'warning' : 'neutral'}>
                    {late ? `Late, was due week ${o.requestedWeek}` : dueNow ? 'Due this week' : `Due week ${o.requestedWeek}`}
                  </Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-muted">No open orders</p>
        )}
      </Card>
    </div>
  );
}

/** Which tab holds the document behind a flow chip. */
function tabForStep(step: Pick<FlowStep, 'kind' | 'docId'>): Tab {
  switch (step.kind) {
    case 'requisition':
      return 'requisitions';
    case 'po':
      return 'orders';
    case 'shipment':
      return step.docId ? 'receiving' : 'orders';
    case 'receipt':
      return 'receiving';
    default:
      return 'invoices';
  }
}

function Pipeline({ state, onOpen }: { state: SimState; onOpen: (tab: Tab) => void }) {
  const flows = buildDocFlows(state);
  const open = flows.filter((f) => !f.finished);
  const done = flows.filter((f) => f.finished);
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="mb-1 text-lg font-medium">Every purchase, step by step</h2>
        <p className="mb-3 text-base text-muted">
          Each row follows one purchase order from requisition to payment. Every document points back to the one before it, which is what an ERP means by integration. Click a step to open it.
        </p>
        <DocFlowLegend />
      </Card>
      {!flows.length && <Card><p className="text-muted">No purchase orders yet. Start with a requisition.</p></Card>}
      {open.map((f) => (
        <DocFlowCard key={f.poId} flow={f} onSelect={(st) => onOpen(tabForStep(st))} />
      ))}
      {done.length > 0 && (
        <details className="rounded-xl border border-line bg-surface p-4">
          <summary className="cursor-pointer font-medium">Finished ({done.length})</summary>
          <div className="mt-3 space-y-3">
            {done.map((f) => <DocFlowCard key={f.poId} flow={f} compact onSelect={(st) => onOpen(tabForStep(st))} />)}
          </div>
        </details>
      )}
    </div>
  );
}

function PlanningRow({ state, materialId, act }: { state: SimState; materialId: string; act: (a: Action) => void }) {
  const m = state.master.materials.find((x) => x.id === materialId)!;
  const p = planningOf(m);
  const [rop, setRop] = useState(String(p.reorderPoint));
  const [lot, setLot] = useState(String(p.fixedLotSize || ''));
  const [safety, setSafety] = useState(String(p.safetyStock));
  const vendor = sourceVendor(state, m.id);
  const position = stockPosition(state, m.id);
  const changed = Number(rop) !== p.reorderPoint || Number(lot) !== p.fixedLotSize || Number(safety) !== p.safetyStock;
  const input = 'min-h-11 w-24 rounded-lg border border-line bg-surface px-3 text-right text-base tabular-nums';
  return (
    <tr className="border-b border-line align-middle">
      <td className="py-2">
        <div className="font-medium">{m.name}</div>
        <div className="text-sm text-muted">{vendor ? `${vendor.name}, ${leadTimeOf(state, m.id)} wk` : 'No supplier'}</div>
      </td>
      <td className="py-2 text-right tabular-nums">
        <span className={position <= p.reorderPoint ? 'font-medium text-amber' : ''}>{position}</span>
      </td>
      <td className="py-2 text-right">
        <input aria-label={`Safety stock for ${m.name}`} type="number" min={0} step={1} value={safety} onChange={(e) => setSafety(e.target.value)} className={input} />
      </td>
      <td className="py-2 text-right">
        <input aria-label={`Reorder point for ${m.name}`} type="number" min={0} step={1} value={rop} onChange={(e) => setRop(e.target.value)} className={input} />
      </td>
      <td className="py-2 text-right">
        <input aria-label={`Order quantity for ${m.name}`} type="number" min={1} step={1} value={lot} onChange={(e) => setLot(e.target.value)} className={input} />
      </td>
      <td className="py-2 pl-3 text-right">
        <Button
          variant={changed ? 'primary' : 'secondary'}
          disabled={!changed}
          onClick={() =>
            act({
              type: 'setPlanningParams',
              materialId: m.id,
              mrpType: 'VB',
              safetyStock: Math.max(0, Math.floor(Number(safety) || 0)),
              reorderPoint: Math.max(0, Math.floor(Number(rop) || 0)),
              lotSizing: 'FX',
              fixedLotSize: Math.max(1, Math.floor(Number(lot) || 1)),
            })
          }
        >
          Save
        </Button>
      </td>
    </tr>
  );
}

function Planning({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const weeklyUse = state.config.demand.reduce((s, d) => s + d.meanPerWeek, 0);
  const auto = state.docs.pos.filter((p) => p.auto);
  const orderingCost = -state.finance.ledger.filter((e) => e.category === 'ordering').reduce((s, e) => s + e.amount, 0);
  return (
    <div className="space-y-5">
      <Card>
        <h2 className="mb-1 text-lg font-medium">Reorder point planning</h2>
        <p className="mb-3 text-base text-muted">
          At the end of each week the system checks every part. When its stock position (on hand plus on order) is at or below the
          reorder point, it orders the order quantity from the supplier shown. Each part is used about {weeklyUse} a week. Every purchase
          order costs {money(state.config.orderCostPerPo ?? 0)} to place.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-base">
            <thead>
              <tr className="border-b border-line text-left text-sm text-muted">
                <th className="py-2 font-medium">Part and supplier</th>
                <th className="py-2 text-right font-medium">Stock position</th>
                <th className="py-2 text-right font-medium">Safety stock</th>
                <th className="py-2 text-right font-medium">Reorder point</th>
                <th className="py-2 text-right font-medium">Order quantity</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {PARTS.map((m) => <PlanningRow key={m.id} state={state} materialId={m.id} act={act} />)}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">Safety stock is your buffer. Put it into the reorder point: use during the lead time plus safety stock.</p>
      </Card>
      <Card>
        <h2 className="mb-1 text-lg font-medium">Orders the system placed</h2>
        <p className="mb-3 text-base text-muted">{auto.length} so far, {money(orderingCost)} in ordering cost.</p>
        {auto.length ? (
          <ul className="divide-y divide-line">
            {[...auto].reverse().slice(0, 12).map((po) => (
              <li key={po.id} className="flex flex-wrap items-center gap-3 py-2 text-base">
                <span className="font-medium"><Doc>{po.id}</Doc></span>
                <span className="min-w-0 flex-1">{po.lines.map((l) => `${l.qty} × ${nameOf(l.materialId)}`).join(', ')} from {vendorName(state, po.vendorId)}</span>
                <span className="text-sm text-muted">Week {po.week}, due week {po.expectedWeek}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">None yet. They appear after you end a week.</p>
        )}
      </Card>
    </div>
  );
}

function Requisitions({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const [materialId, setMaterialId] = useState(PARTS[0].id);
  const [qty, setQty] = useState(20);
  const [note, setNote] = useState('');
  const [vendorFor, setVendorFor] = useState<Record<string, string>>({});
  const prs = [...state.docs.prs].reverse();

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <Card>
        <h2 className="mb-3 text-lg font-medium">New purchase requisition</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            act({ type: 'createRequisition', lines: [{ materialId, qty }], note: note || undefined });
            setNote('');
          }}
        >
          <label className="block">
            <span className="mb-1 block text-base font-medium">Part</span>
            <select id="pr-material" value={materialId} onChange={(e) => setMaterialId(e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-base">
              {PARTS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-base font-medium">Quantity</span>
            <input id="pr-qty" type="number" min={1} step={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} className="min-h-11 w-full rounded-lg border border-line px-3 text-base" />
          </label>
          <label className="block">
            <span className="mb-1 block text-base font-medium">Reason (optional)</span>
            <input id="pr-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Frames run out in week 3" className="min-h-11 w-full rounded-lg border border-line px-3 text-base" />
          </label>
          <Button type="submit" className="w-full">Create requisition</Button>
        </form>
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-medium">Requisitions</h2>
        {!prs.length && <p className="text-muted">No requisitions yet. Create one when a part is running low.</p>}
        <ul className="space-y-3">
          {prs.map((pr) => {
            const line = pr.lines[0];
            const sellers = state.master.vendors.filter((v) => v.prices[line.materialId] !== undefined);
            const chosen = vendorFor[pr.id] ?? sellers[0]?.id;
            return (
              <li key={pr.id} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium"><Doc>{pr.id}</Doc></span>
                  <span>{line.qty} × {nameOf(line.materialId)}</span>
                  <Badge tone={pr.status === 'open' ? 'warning' : pr.status === 'approved' ? 'brand' : pr.status === 'converted' ? 'good' : 'neutral'}>
                    {pr.status === 'open' ? 'Waiting for approval' : pr.status === 'converted' ? 'Turned into a PO' : pr.status === 'approved' ? 'Approved' : 'Rejected'}
                  </Badge>
                </div>
                {pr.note && <div className="mt-1 text-sm text-muted">{pr.note}</div>}
                {pr.status === 'open' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={() => act({ type: 'approveRequisition', prId: pr.id })}>Approve</Button>
                    <Button variant="secondary" onClick={() => act({ type: 'rejectRequisition', prId: pr.id })}>Reject</Button>
                  </div>
                )}
                {pr.status === 'approved' && (
                  <div className="mt-3 space-y-2">
                    <div className="text-base font-medium">Choose a vendor</div>
                    {sellers.map((v) => (
                      <label key={v.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${chosen === v.id ? 'border-pine-500 bg-pine-50' : 'border-line'}`}>
                        <input type="radio" name={`vendor-${pr.id}`} checked={chosen === v.id} onChange={() => setVendorFor((m) => ({ ...m, [pr.id]: v.id }))} className="mt-1 h-4 w-4 accent-[#3ecf8e]" />
                        <div className="min-w-0 flex-1 text-base">
                          <div className="font-medium">{v.name}</div>
                          <div className="text-muted">
                            {money2(v.prices[line.materialId])} each · {v.leadTimeWeeks} week lead time · on time {pct(v.onTimeRate)} · {v.paymentTerms}
                          </div>
                          <div className="text-muted">Total {money(v.prices[line.materialId] * line.qty)}, arrives week {state.week + v.leadTimeWeeks} if on time</div>
                        </div>
                      </label>
                    ))}
                    <Button onClick={() => chosen && act({ type: 'createPurchaseOrder', vendorId: chosen, prId: pr.id, lines: [{ materialId: line.materialId, qty: line.qty }] })}>
                      Send purchase order
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

function PurchaseOrders({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const pos = [...state.docs.pos].reverse();
  const STATUS: Record<string, string> = { open: 'Open', shipped: 'On the dock', received: 'Received', closed: 'Closed', cancelled: 'Cancelled' };
  return (
    <Card>
      <h2 className="mb-3 text-lg font-medium">Purchase orders</h2>
      {!pos.length && <p className="text-muted">No purchase orders yet</p>}
      <ul className="space-y-3">
        {pos.map((po) => {
          const late = po.status === 'open' && po.expectedWeek > po.dueWeek;
          const fee = lineTotal(po.lines) * state.config.expediteFeeRate;
          return (
            <li key={po.id} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium"><Doc>{po.id}</Doc></span>
                <span className="text-muted">{vendorName(state, po.vendorId)}</span>
                <Badge tone={po.status === 'cancelled' ? 'neutral' : late ? 'bad' : po.status === 'open' ? 'brand' : 'good'}>{late ? 'Running late' : STATUS[po.status]}</Badge>
                {po.expedited && <Badge tone="warning">Expedited</Badge>}
                {!po.prId && <Badge tone="warning">No requisition</Badge>}
              </div>
              <div className="mt-1 text-base">
                {po.lines.map((l) => `${l.qty} × ${nameOf(l.materialId)} at ${money2(l.unitPrice)}`).join(', ')} · {money(lineTotal(po.lines))}
              </div>
              {po.status === 'open' && (
                <>
                  <div className="mt-1 text-sm text-muted">
                    Promised for week {po.dueWeek}{po.expectedWeek !== po.dueWeek ? `, now expected week ${po.expectedWeek}` : ''}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {po.expectedWeek > state.week + 1 && (
                      <Button variant="secondary" onClick={() => act({ type: 'expeditePurchaseOrder', poId: po.id })}>
                        Expedite for {money(fee)}
                      </Button>
                    )}
                    <Button variant="danger" onClick={() => act({ type: 'cancelPurchaseOrder', poId: po.id })}>Cancel PO</Button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Receiving({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const waiting = state.docs.shipments.filter((s) => !s.received);
  const receipts = [...state.docs.receipts].reverse();
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <h2 className="mb-1 text-lg font-medium">Waiting on the dock</h2>
        <p className="mb-3 text-base text-muted">Parts here cannot be used until you post a goods receipt.</p>
        {!waiting.length && <p className="text-muted">The dock is empty</p>}
        <ul className="space-y-3">
          {waiting.map((s) => (
            <li key={s.id} className="rounded-lg border border-amber/40 bg-amber-50 p-3">
              <div className="font-medium"><Doc>{s.id}</Doc> for <Doc>{s.poId}</Doc></div>
              <div className="text-base">{vendorName(state, s.vendorId)} · {s.lines.map((l) => `${l.qtyShipped} × ${nameOf(l.materialId)}`).join(', ')}</div>
              <div className="mt-1 text-sm text-muted">Arrived week {s.week}</div>
              <Button className="mt-3" onClick={() => act({ type: 'postGoodsReceipt', shipmentId: s.id })}>Inspect and post goods receipt</Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="mb-3 text-lg font-medium">Goods receipts</h2>
        {!receipts.length && <p className="text-muted">None posted yet</p>}
        <ul className="divide-y divide-line">
          {receipts.map((r) => (
            <li key={r.id} className="py-2 text-base">
              <span className="font-medium"><Doc>{r.id}</Doc></span> for <Doc>{r.poId}</Doc>, week {r.week}:{' '}
              {r.lines.map((l) => `${l.qtyReceived} good${l.qtyDamaged ? `, ${l.qtyDamaged} damaged` : ''} ${nameOf(l.materialId).toLowerCase()}`).join('; ')}
              {r.lines.some((l) => l.qtyDamaged) && <span className="ml-2"><Badge tone="warning">OS&amp;D</Badge></span>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const MATCH: Record<string, { label: string; tone: 'good' | 'warning' | 'bad' | 'neutral' }> = {
  matched: { label: 'Matched', tone: 'good' },
  awaiting_receipt: { label: 'No goods receipt', tone: 'warning' },
  price_variance: { label: 'Price variance', tone: 'bad' },
  qty_variance: { label: 'Quantity variance', tone: 'bad' },
  disputed: { label: 'Disputed', tone: 'neutral' },
};

function Invoices({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const unpaid = state.docs.invoices.filter((i) => !i.paid).sort((a, b) => a.dueWeek - b.dueWeek);
  const paid = state.docs.invoices.filter((i) => i.paid).reverse();
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card>
        <h2 className="mb-3 text-lg font-medium">Invoice inbox</h2>
        {!unpaid.length && <p className="text-muted">No invoices waiting</p>}
        <ul className="space-y-3">
          {unpaid.map((inv) => {
            const m = MATCH[inv.matchStatus];
            const discount = inv.discountWeek !== undefined && state.week <= inv.discountWeek;
            const dueSoon = inv.dueWeek <= state.week;
            return (
              <li key={inv.id} className="rounded-lg border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium"><Doc>{inv.id}</Doc></span>
                  <span className="text-muted">{vendorName(state, inv.vendorId)} · <Doc>{inv.poId}</Doc></span>
                  <Badge tone={m.tone}>{m.label}</Badge>
                </div>
                <div className="mt-1 text-base">
                  {inv.lines.map((l) => `${l.qty} × ${nameOf(l.materialId)} at ${money2(l.unitPrice)}`).join(', ')} · <span className="font-medium">{money2(inv.total)}</span>
                </div>
                <ul className="mt-1 text-sm text-muted">
                  {inv.matchNotes.map((n) => <li key={n}>{n}</li>)}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2 text-sm">
                  <Badge tone={dueSoon ? 'bad' : 'neutral'}>{dueSoon ? `Due this week (week ${inv.dueWeek})` : `Due week ${inv.dueWeek}`}</Badge>
                  {discount && <Badge tone="good">2% off if paid by week {inv.discountWeek}</Badge>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {inv.matchStatus !== 'disputed' && (
                    <Button variant={inv.matchStatus === 'matched' ? 'primary' : 'danger'} onClick={() => act({ type: 'payInvoice', invoiceId: inv.id })}>
                      {inv.matchStatus === 'matched' ? 'Pay' : 'Pay anyway'}
                    </Button>
                  )}
                  {(inv.matchStatus === 'price_variance' || inv.matchStatus === 'qty_variance') && (
                    <Button variant="secondary" onClick={() => act({ type: 'disputeInvoice', invoiceId: inv.id })}>Dispute with vendor</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card>
        <h2 className="mb-3 text-lg font-medium">Paid</h2>
        {!paid.length && <p className="text-muted">Nothing paid yet</p>}
        <ul className="divide-y divide-line">
          {paid.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-base">
              <span><Doc>{i.id}</Doc> · {vendorName(state, i.vendorId)}</span>
              <span className="tabular-nums">{money2(i.total)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

// ---------- Final results ----------

function FinalResults({ activity, state, prediction, pending, onPredict, onRetry, onReplay, onContinue, continueLabel }: {
  activity: RunTheBusinessActivity;
  state: SimState;
  prediction?: Prediction;
  pending?: Prediction;
  onPredict: (p: Prediction | null) => void;
  onRetry: () => void;
  onReplay?: (week: number) => void;
  onContinue: () => void;
  continueLabel: string;
}) {
  const { points, results } = scoreRun(activity, state);
  const summary = summarizeRun(state.kpiHistory);
  const chains = explainRun(state);
  const [logOpen, setLogOpen] = useState(false);
  const jumpToWeek = (week: number) => {
    setLogOpen(true);
    requestAnimationFrame(() => {
      const el = document.getElementById(`log-week-${week}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el?.focus({ preventScroll: true });
    });
  };
  return (
    <div className="space-y-6">
      <ResultBanner points={points} max={activity.scoring.maxPoints} passAt={activity.scoring.passAt} onRetry={onRetry} onContinue={onContinue} continueLabel={continueLabel} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiTile label="OTIF" value={pct(summary.otif)} tone={(summary.otif ?? 1) >= 0.9 ? 'good' : 'bad'} />
        <KpiTile label="Total cost" value={money(summary.totalCost)} note={`Revenue ${money(summary.revenue)}`} />
        <KpiTile label="Inventory turns" value={summary.avgInventoryTurns.toFixed(1)} note={`Avg inventory ${money(summary.avgInventoryValue)}`} />
        <KpiTile label="Ending cash" value={money(summary.endingCash)} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-medium">Targets</h2>
          <ul className="space-y-2">
            {results.map((r) => (
              <li key={r.kpi} className="flex items-start gap-3">
                <span className={`mt-1 shrink-0 ${r.met ? 'text-good' : 'text-[#ff8a75]'}`}><StatusIcon status={r.met ? 'done' : 'cancelled'} className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <div>{r.label}</div>
                  <div className="text-sm text-muted">You: {formatKpi(r.kpi, r.actual)}</div>
                </div>
                <span className={`shrink-0 text-sm tabular-nums ${r.met ? 'text-good' : 'text-muted'}`}>{r.met ? r.points : 0} / {r.points}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-medium">OTIF by week</h2>
          <OtifBars history={state.kpiHistory} />
          <h2 className="mb-2 mt-6 text-lg font-medium">Inventory value by week</h2>
          <MoneyLine history={state.kpiHistory} pick={(k) => k.inventoryValue} label="Inventory value by week" />
        </Card>
      </div>
      <RunDebrief
        state={state}
        results={results}
        chains={chains}
        tips={activity.debrief?.tips ?? []}
        points={points}
        prediction={prediction}
        pending={pending}
        onPredict={onPredict}
        onJumpToWeek={jumpToWeek}
        onReplay={onReplay}
      />
      <details className="rounded-xl border border-line bg-surface p-5" open={logOpen} onToggle={(e) => setLogOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-lg font-medium">Full event log</summary>
        <div className="mt-4"><EventList events={state.events} idPrefix="log-week-" /></div>
      </details>
    </div>
  );
}

export function formatKpi(kpi: string, v: number): string {
  if (kpi === 'otif' || kpi === 'fillRate') return pct(v);
  if (['totalCost', 'lowestCash', 'endingCash', 'avgInventoryValue', 'orderingCost'].includes(kpi)) return money(v);
  return String(v);
}
