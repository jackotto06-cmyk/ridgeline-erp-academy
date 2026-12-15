import { useState } from 'react';
import {
  capacityPlan,
  expectedGood,
  getMaterial,
  missingComponents,
  qtyForYield,
  scrapFor,
  toStart,
  weeklyCapacity,
  type ProductionOrder,
  type SimState,
} from '../../engine';
import { docNo, parseDocNo } from '../../courses/docNo';
import { useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field, Pill, type HelpItem } from './parts';

const producible = (s: SimState): HelpItem[] =>
  s.master.materials.filter((m) => s.master.boms.some((b) => b.parentId === m.id)).map((m) => ({ key: m.id, label: m.name }));
const lastEvent = (s: SimState) => s.events.at(-1);

/** System status the way an ERP abbreviates it. */
export const PROD_STATUS: Record<ProductionOrder['status'], { code: string; label: string; tone?: 'ok' | 'err' | 'warn' }> = {
  created: { code: 'CRTD', label: 'Created', tone: 'warn' },
  released: { code: 'REL', label: 'Released' },
  completed: { code: 'CNF TECO', label: 'Confirmed, complete', tone: 'ok' },
  cancelled: { code: 'DLT', label: 'Cancelled' },
};

// ---------------------------------------------------------------- Create

export function ProdCreate() {
  const { state, run, say, open } = useWb();
  const W = state.week;
  const [mat, setMat] = useState('BIKE-CITY');
  const [qty, setQty] = useState('');
  const [start, setStart] = useState(String(W));
  const [finish, setFinish] = useState(String(W));
  const [bad, setBad] = useState<string[]>([]);
  const m = state.master.materials.find((x) => x.id === mat.trim().toUpperCase());
  const bom = m && state.master.boms.find((b) => b.parentId === m.id);
  const n = Math.floor(Number(qty));
  const rate = state.config.scrapRate ?? 0;

  const save = (release: boolean) => {
    const missing = [!bom && 'Material', !(n > 0) && 'Quantity', !(Number(start) >= W) && 'Start', !(Number(finish) >= Number(start)) && 'Finish'].filter(Boolean) as string[];
    setBad(missing);
    if (missing.length) return say(`Check the entry fields: ${missing.join(', ')}`, 'err');
    const r = run({ type: 'createProductionOrder', materialId: m!.id, qty: n, startWeek: Number(start), dueWeek: Number(finish), release });
    if (!r.state) return say(r.error, 'err');
    const po = r.state.docs.productionOrders.at(-1)!;
    const e = lastEvent(r.state);
    say(
      release
        ? e?.kind === 'warning'
          ? `Production order ${docNo(po.id)} released with missing parts. ${e.text.replace(/^.*missing parts: /, 'Missing: ')}`
          : `Production order ${docNo(po.id)} created and released`
        : `Production order ${docNo(po.id)} created. Release it in PROD-LIST`,
      release && e?.kind === 'warning' ? 'warn' : 'ok',
    );
    open('prod-list');
  };

  return (
    <>
      <AppHeader app="prod-create" />
      <div className="wb-body">
        <Card title="Header">
          <div className="wb-form">
            <Field label="Material" required value={mat} onChange={setMat} bad={bad.includes('Material')} hint={m?.name} help={{ title: 'Select material', items: () => producible(state) }} />
            <Field label="Plant" readOnly value="RB01 Ridgeline Bikes" />
            <Field label="Order type" readOnly value="PP01  Standard production order" />
            <Field label="Total quantity (ea)" required value={qty} onChange={setQty} bad={bad.includes('Quantity')} inputMode="numeric"
              hint={n > 0 && rate ? `Expected yield ${n - scrapFor(state, n)} at ${Math.round(rate * 100)}% scrap` : rate ? `Scrap rate ${Math.round(rate * 100)}%: for 20 good, start ${qtyForYield(state, 20)}` : undefined} />
            <Field label="Basic start (week)" required value={start} onChange={setStart} bad={bad.includes('Start')} inputMode="numeric" hint={`This is week ${W}`} />
            <Field label="Basic finish (week)" required value={finish} onChange={setFinish} bad={bad.includes('Finish')} inputMode="numeric" />
          </div>
        </Card>
        {bom && (
          <Card title="Components (copied from the BOM, reserved for this order)">
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Item</th><th>Component</th><th>Description</th><th className="n">Per unit</th><th className="n">Requirement</th><th className="n">Unrestricted stock</th></tr>
                </thead>
                <tbody>
                  {bom.lines.map((l, i) => {
                    const need = (n > 0 ? n : 0) * l.qty;
                    const have = state.inventory[l.componentId]?.onHand ?? 0;
                    return (
                      <tr key={l.componentId}>
                        <td>{String((i + 1) * 10).padStart(4, '0')}</td>
                        <td>{l.componentId}</td>
                        <td>{getMaterial(state, l.componentId).name}</td>
                        <td className="n">{l.qty}</td>
                        <td className="n">{need || ''}</td>
                        <td className={`n${need > have ? ' short' : ''}`}>{have}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="wb-hint" style={{ marginTop: 8 }}>Components are backflushed: they leave stock when the shop confirms finished units, scrapped units included.</p>
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn onClick={() => save(false)}>Save</Btn>
        <Btn primary onClick={() => save(true)}>Save and release</Btn>
      </Bar>
    </>
  );
}

// ---------------------------------------------------------------- List and release

export function ProdList() {
  const { state, run, say, open, param } = useWb();
  const [filter, setFilter] = useState(param ?? '');
  const id = filter.trim() ? parseDocNo(filter) : null;
  const plan = capacityPlan(state, 6);
  const finish = new Map(plan.orders.map((o) => [o.orderId, o]));
  const orders = [...state.docs.productionOrders].reverse().filter((o) => !id || o.id === id);

  const release = (po: ProductionOrder) => {
    const r = run({ type: 'releaseProductionOrder', orderId: po.id });
    if (!r.state) return say(r.error, 'err');
    const e = lastEvent(r.state);
    say(e?.kind === 'warning' ? `Order ${docNo(po.id)} released. Availability check: ${e.text.replace(/^.*missing parts: /, 'missing ')}` : `Order ${docNo(po.id)} released. All components available`, e?.kind === 'warning' ? 'warn' : 'ok');
  };
  const close = (po: ProductionOrder) => {
    const started = po.qtyGood + po.qtyScrap;
    const r = run({ type: 'cancelProductionOrder', orderId: po.id });
    if (!r.state) return say(r.error, 'err');
    say(started ? `Order ${docNo(po.id)} technically completed at ${started}` : `Order ${docNo(po.id)} deleted`, 'ok');
  };

  return (
    <>
      <AppHeader app="prod-list" />
      <div className="wb-body">
        <Card title="Selection">
          <div className="wb-form">
            <Field label="Production order" value={filter} onChange={setFilter} placeholder="Blank = all orders" bad={!!filter.trim() && !id} />
            <Field label="Plant" readOnly value="RB01 Ridgeline Bikes" />
          </div>
        </Card>
        <Card title={`Production orders (${orders.length})`}>
          {orders.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Order</th><th>Material</th><th className="n">Target qty</th><th className="n">Confirmed yield</th><th className="n">Scrap</th><th>Start</th><th>Finish</th><th>Status</th><th>Schedule</th><th /></tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const st = PROD_STATUS[o.status];
                    const sched = finish.get(o.id);
                    const missing = o.status === 'released' && toStart(o) > 0 ? missingComponents(state, o) : [];
                    return (
                      <tr key={o.id}>
                        <td>{docNo(o.id)}</td>
                        <td>{o.materialId}</td>
                        <td className="n">{o.qty}</td>
                        <td className="n">{o.qtyGood}</td>
                        <td className="n">{o.qtyScrap || ''}</td>
                        <td>Week {o.startWeek}</td>
                        <td>Week {o.dueWeek}</td>
                        <td><Pill tone={st.tone}>{st.code}</Pill> {st.label}{missing.length ? <> <Pill tone="err">Missing parts</Pill></> : ''}</td>
                        <td>
                          {sched ? (sched.late ? <Pill tone="err">{sched.finishWeek ? `Finishes week ${sched.finishWeek}` : 'Not schedulable'}</Pill> : `Finishes week ${sched.finishWeek}`) : ''}
                        </td>
                        <td className="n">
                          {o.status === 'created' && <Btn primary onClick={() => release(o)}>Release</Btn>}{' '}
                          {(o.status === 'created' || o.status === 'released') && (
                            <Btn negative onClick={() => close(o)}>{o.qtyGood + o.qtyScrap ? 'TECO' : 'Delete'}</Btn>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No production orders. Create one in PROD-CREATE, or convert a planned order in MRP-LIST.</p>
          )}
          <p className="wb-hint" style={{ marginTop: 8 }}>
            The shop works on released orders in order of finish week and confirms good units and scrap at the end of each week (SAP: CO11N).
            Expected yield still to come: {state.docs.productionOrders.reduce((t, o) => t + expectedGood(state, o), 0)} ea.
          </p>
        </Card>
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Back</Btn>
        <Btn onClick={() => open('capacity')}>Capacity</Btn>
        <Btn primary onClick={() => open('prod-create')}>Create order</Btn>
      </Bar>
    </>
  );
}

// ---------------------------------------------------------------- Capacity

export function CapacityApp() {
  const { state, run, say, open } = useWb();
  const plan = capacityPlan(state, 6);
  const regular = state.config.assemblyCapacity;
  const max = state.config.overtimeCapacity ?? 0;
  const [ot, setOt] = useState(String(state.config.overtimeUnits ?? 0));
  const saveOt = () => {
    const r = run({ type: 'setOvertime', units: Math.floor(Number(ot) || 0) });
    if (!r.state) return say(r.error, 'err');
    say(`Shift plan saved: capacity ${weeklyCapacity(r.state)} ea a week`, 'ok');
  };
  const late = plan.orders.filter((o) => o.late);
  return (
    <>
      <AppHeader app="capacity" />
      <div className="wb-body">
        <Card title="Work center ASSY-01  Bike assembly line">
          <div className="wb-form">
            <Field label="Regular capacity" readOnly value={`${regular} ea a week`} />
            {max > 0 ? (
              <Field label={`Overtime (0 to ${max} ea a week)`} value={ot} onChange={setOt} inputMode="numeric" hint={`${state.config.overtimeCostPerUnit ? `$${state.config.overtimeCostPerUnit} per unit built on overtime` : ''}`} />
            ) : (
              <Field label="Overtime" readOnly value="Not available" />
            )}
          </div>
          {max > 0 && <div style={{ marginTop: 12 }}><Btn onClick={saveOt}>Save shift plan</Btn></div>}
        </Card>
        <Card title="Load by week">
          <div className="wb-scroll">
            <table>
              <thead>
                <tr><th>Week</th><th className="n">Capacity</th><th className="n">Load</th><th className="n">Load %</th><th>Orders</th></tr>
              </thead>
              <tbody>
                {plan.weeks.map((w) => {
                  const pctLoad = w.capacity ? Math.round((w.total / w.capacity) * 100) : 0;
                  return (
                    <tr key={w.week}>
                      <td>{w.week}</td>
                      <td className="n">{w.capacity}</td>
                      <td className="n">{w.total}</td>
                      <td className={`n${pctLoad >= 100 ? ' short' : ''}`}>{pctLoad}%</td>
                      <td>{w.load.map((l) => `${docNo(l.orderId)} (${l.qty}${l.released ? '' : ', not released'})`).join(', ')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="wb-hint" style={{ marginTop: 8 }}>
            Scheduled forward from this week: earliest finish week first, never before an order's start week. Parts are not checked here.
          </p>
        </Card>
        {late.length > 0 && (
          <Card title="Orders that finish late">
            <ul className="wb-list">
              {late.map((o) => {
                const po = state.docs.productionOrders.find((p) => p.id === o.orderId)!;
                return <li key={o.orderId}>{docNo(o.orderId)}: due week {po.dueWeek}, finishes week {o.finishWeek ?? '?'}. Start it earlier, add overtime or move other work.</li>;
              })}
            </ul>
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Back</Btn>
        <Btn primary onClick={() => open('prod-list')}>Production orders</Btn>
      </Bar>
    </>
  );
}
