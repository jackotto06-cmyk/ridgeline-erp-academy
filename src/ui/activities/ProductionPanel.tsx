// The Production tab of a run-the-business round (Module 5 and 6): what customers want each
// week against what the shop can build, a form for production orders, overtime, and the orders.

import { useState } from 'react';
import {
  capacityPlan,
  expectedGood,
  qtyForYield,
  scrapFor,
  toStart,
  weeklyCapacity,
  type Action,
  type ProductionOrder,
  type SimState,
} from '../../engine';
import { Badge, Button, Card } from '../components/ui';
import { money } from '../components/format';
import { Doc } from '../components/DocText';

const BIKE = 'BIKE-CITY';
const WEEKS = 4;

/** Units customers still want, by due week; anything past due counts in this week. */
function dueByWeek(state: SimState): Record<number, number> {
  const out: Record<number, number> = {};
  for (const o of state.docs.salesOrders) {
    if (o.status !== 'open') continue;
    const line = o.lines.find((l) => l.materialId === BIKE);
    if (!line) continue;
    const week = Math.max(state.week, o.requestedWeek);
    out[week] = (out[week] ?? 0) + line.qty - (o.shippedQty ?? 0);
  }
  return out;
}

export function ProductionPanel({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const W = state.week;
  const plan = capacityPlan(state, WEEKS);
  const due = dueByWeek(state);
  const capacity = weeklyCapacity(state);
  const scrapRate = state.config.scrapRate ?? 0;
  const onHand = state.inventory[BIKE]?.onHand ?? 0;

  // Running balance: bikes in stock, plus good bikes each week's planned load should yield, minus bikes due.
  let balance = onHand;
  const rows = plan.weeks.map((w) => {
    const output = w.load.reduce((s, l) => s + l.qty, 0);
    const good = Math.round(output * (1 - scrapRate));
    balance += good - (due[w.week] ?? 0);
    return { ...w, due: due[w.week] ?? 0, good, balance };
  });
  const firstGap = rows.find((r) => r.balance < 0);

  return (
    <div className="space-y-5">
      <Card>
        <h2 className="mb-1 text-lg font-medium">Demand and capacity</h2>
        <p className="mb-3 text-base text-muted">
          {onHand} finished bikes in stock. The shop builds up to {capacity} a week
          {capacity > state.config.assemblyCapacity ? `, ${capacity - state.config.assemblyCapacity} of them on overtime` : ''}, working on released orders in
          due-week order{scrapRate ? `, and scraps about 1 in ${Math.round(1 / scrapRate)}` : ''}. The load counts created orders too, so you can see them before releasing.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-base">
            <thead>
              <tr className="border-b border-line text-left text-sm text-muted">
                <th className="py-2 font-medium">Week</th>
                <th className="py-2 text-right font-medium">Bikes due</th>
                <th className="py-2 pl-4 font-medium">Load against capacity</th>
                <th className="py-2 text-right font-medium">Good bikes out</th>
                <th className="py-2 text-right font-medium">Stock after shipping</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const over = r.total >= r.capacity;
                return (
                  <tr key={r.week} className="border-b border-line align-middle">
                    <td className="py-2">{r.week === W ? `Week ${r.week} (now)` : `Week ${r.week}`}</td>
                    <td className="py-2 text-right tabular-nums">{r.due || ''}</td>
                    <td className="py-2 pl-4">
                      <div className="flex items-center gap-3">
                        <div className="relative h-3 w-40 overflow-hidden rounded-full bg-pine-50" aria-hidden>
                          <div
                            className={`h-full rounded-full ${over ? 'bg-amber' : 'bg-pine-500'}`}
                            style={{ width: `${Math.min(100, (r.total / Math.max(1, r.capacity)) * 100)}%` }}
                          />
                        </div>
                        <span className="text-sm tabular-nums text-muted">{r.total} of {r.capacity}</span>
                      </div>
                    </td>
                    <td className="py-2 text-right tabular-nums">{r.good || ''}</td>
                    <td className={`py-2 text-right font-medium tabular-nums ${r.balance < 0 ? 'text-[#ff8a75]' : ''}`}>{r.balance}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">
          {firstGap
            ? `Week ${firstGap.week} comes up ${-firstGap.balance} bikes short. Cover it with an order that finishes by then, or start one earlier if that week is full.`
            : 'Every week shown is covered by stock and the orders you have planned.'}{' '}
          Good bikes out assumes the usual scrap.
        </p>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <NewOrder key={`${W}-${firstGap?.week}-${firstGap?.balance}`} state={state} act={act} suggest={firstGap ? qtyForYield(state, -firstGap.balance) : 0} suggestWeek={firstGap?.week} />
        <Overtime state={state} act={act} />
      </div>

      <Orders state={state} act={act} lateIds={new Set(plan.orders.filter((o) => o.late).map((o) => o.orderId))} finish={new Map(plan.orders.map((o) => [o.orderId, o.finishWeek]))} />
    </div>
  );
}

function NewOrder({ state, act, suggest, suggestWeek }: { state: SimState; act: (a: Action) => void; suggest: number; suggestWeek?: number }) {
  const W = state.week;
  const [qty, setQty] = useState(String(suggest || 20));
  const [start, setStart] = useState(W);
  const [due, setDue] = useState(suggestWeek ?? W);
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  const good = n - scrapFor(state, n);
  const weeks = Array.from({ length: WEEKS + 1 }, (_, i) => W + i);
  const field = 'min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-base';
  const create = (release: boolean) => act({ type: 'createProductionOrder', materialId: BIKE, qty: n, startWeek: start, dueWeek: Math.max(start, due), release });
  return (
    <Card>
      <h2 className="mb-3 text-lg font-medium">New production order</h2>
      <div className="grid grid-cols-3 gap-3">
        <label className="block">
          <span className="mb-1 block text-base font-medium">City bikes</span>
          <input aria-label="Quantity to start" type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} className={`${field} tabular-nums`} />
        </label>
        <label className="block">
          <span className="mb-1 block text-base font-medium">Start week</span>
          <select value={start} onChange={(e) => { const v = Number(e.target.value); setStart(v); if (due < v) setDue(v); }} className={field}>
            {weeks.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-base font-medium">Finish week</span>
          <select value={Math.max(due, start)} onChange={(e) => setDue(Number(e.target.value))} className={field}>
            {weeks.filter((w) => w >= start).map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-2 text-sm text-muted">
        {n ? `Starts ${n}, expected to yield ${good} good bikes.` : 'Enter how many bikes to start.'}
        {suggest ? ` To cover the gap, start ${suggest}.` : ''}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={!n} onClick={() => create(true)}>Create and release</Button>
        <Button variant="secondary" disabled={!n} onClick={() => create(false)}>Create only</Button>
      </div>
    </Card>
  );
}

function Overtime({ state, act }: { state: SimState; act: (a: Action) => void }) {
  const max = state.config.overtimeCapacity ?? 0;
  const current = state.config.overtimeUnits ?? 0;
  const [units, setUnits] = useState(String(current));
  const cost = state.config.overtimeCostPerUnit ?? 0;
  const spent = -state.finance.ledger.filter((e) => e.category === 'overtime').reduce((s, e) => s + e.amount, 0);
  if (!max) {
    return (
      <Card>
        <h2 className="mb-1 text-lg font-medium">Overtime</h2>
        <p className="text-muted">This crew cannot work overtime. Capacity is {state.config.assemblyCapacity} bikes a week.</p>
      </Card>
    );
  }
  const n = Math.max(0, Math.min(max, Math.floor(Number(units) || 0)));
  return (
    <Card>
      <h2 className="mb-1 text-lg font-medium">Overtime</h2>
      <p className="mb-3 text-base text-muted">
        Up to {max} extra bikes a week at {money(cost)} each, charged only for bikes actually built on it. The setting stays until you change it.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-base font-medium">Extra bikes a week</span>
          <input aria-label="Overtime units a week" type="number" min={0} max={max} step={1} value={units} onChange={(e) => setUnits(e.target.value)} className="min-h-11 w-28 rounded-lg border border-line bg-surface px-3 text-right text-base tabular-nums" />
        </label>
        <Button variant={n !== current ? 'primary' : 'secondary'} disabled={n === current} onClick={() => act({ type: 'setOvertime', units: n })}>Save</Button>
      </div>
      <p className="mt-3 text-sm text-muted">
        {current ? `Overtime is on: capacity ${state.config.assemblyCapacity + current} a week.` : 'Overtime is off.'} Spent so far: {money(spent)}.
      </p>
    </Card>
  );
}

const STATUS: Record<ProductionOrder['status'], { label: string; tone: 'neutral' | 'brand' | 'good' | 'warning' }> = {
  created: { label: 'Created', tone: 'warning' },
  released: { label: 'Released', tone: 'brand' },
  completed: { label: 'Complete', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

function Orders({ state, act, lateIds, finish }: { state: SimState; act: (a: Action) => void; lateIds: Set<string>; finish: Map<string, number | null> }) {
  const orders = [...state.docs.productionOrders].reverse();
  const open = orders.filter((o) => o.status === 'created' || o.status === 'released');
  const closed = orders.filter((o) => o.status === 'completed' || o.status === 'cancelled');
  const row = (o: ProductionOrder) => {
    const late = lateIds.has(o.id);
    const started = o.qtyGood + o.qtyScrap;
    return (
      <li key={o.id} className="rounded-lg border border-line p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium"><Doc>{o.id}</Doc></span>
          <span>{o.qty} city bikes</span>
          <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
          {late && <Badge tone="bad">{finish.get(o.id) ? `Finishes week ${finish.get(o.id)}, late` : 'Will finish late'}</Badge>}
        </div>
        <div className="mt-1 text-sm text-muted">
          Start week {o.startWeek}, finish week {o.dueWeek}
          {started ? ` · ${o.qtyGood} good, ${o.qtyScrap} scrapped, ${toStart(o)} still to start` : ''}
          {o.status === 'released' || o.status === 'created' ? ` · about ${expectedGood(state, o)} more good bikes expected` : ''}
        </div>
        {(o.status === 'created' || o.status === 'released') && (
          <div className="mt-3 flex flex-wrap gap-2">
            {o.status === 'created' && <Button onClick={() => act({ type: 'releaseProductionOrder', orderId: o.id })}>Release</Button>}
            <Button variant="danger" onClick={() => act({ type: 'cancelProductionOrder', orderId: o.id })}>
              {started ? 'Complete now' : 'Cancel'}
            </Button>
          </div>
        )}
      </li>
    );
  };
  return (
    <Card>
      <h2 className="mb-3 text-lg font-medium">Production orders</h2>
      {!orders.length && <p className="text-muted">No production orders yet. Nothing gets built until you create and release one.</p>}
      <ul className="space-y-3">{open.map(row)}</ul>
      {closed.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer font-medium">Finished ({closed.length})</summary>
          <ul className="mt-3 space-y-3">{closed.map(row)}</ul>
        </details>
      )}
    </Card>
  );
}
