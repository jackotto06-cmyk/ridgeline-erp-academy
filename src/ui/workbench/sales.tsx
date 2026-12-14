// Order-to-cash apps: sales orders, outbound deliveries and goods issue,
// customer claims (OS&D), billing and customer open items.

import { useState } from 'react';
import {
  available,
  customerName,
  orderQty,
  podDeviation,
  provableQty,
  shippedQty,
  undeliveredQty,
  type CustomerClaim,
  type SalesOrder,
  type SimState,
} from '../../engine';
import { docNo, parseDocNo } from '../../courses/docNo';
import { money, useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field, Pill, type HelpItem } from './parts';

const finishedGoods = (s: SimState): HelpItem[] =>
  s.master.materials.filter((m) => m.type === 'finished').map((m) => ({ key: m.id, label: m.name }));
const customers = (s: SimState): HelpItem[] => s.master.customers.map((c) => ({ key: c.id, label: c.name }));
const materialName = (s: SimState, id: string) => s.master.materials.find((m) => m.id === id)?.name ?? id;
const units = (n: number) => `${n} ea`;

function soStatus(s: SimState, so: SalesOrder): { label: string; tone?: 'ok' | 'err' | 'warn' } {
  if (so.status === 'cancelled') return { label: 'Cancelled', tone: 'err' };
  if (so.status === 'shipped') return { label: 'Shipped', tone: 'ok' };
  const shipped = shippedQty(so);
  if (shipped > 0) return { label: `${shipped} of ${orderQty(so)} shipped`, tone: 'warn' };
  if (s.docs.deliveries.some((d) => d.soId === so.id)) return { label: 'In delivery', tone: 'warn' };
  if (s.week > so.requestedWeek) return { label: 'Backorder', tone: 'err' };
  return { label: 'Open' };
}

// ---------- Create Sales Order (VA01) ----------
export function SoCreate() {
  const { state, run, say, open } = useWb();
  const [cust, setCust] = useState('');
  const [mat, setMat] = useState('');
  const [qty, setQty] = useState('');
  const [week, setWeek] = useState(String(state.week + state.config.customerLeadWeeks));
  const [bad, setBad] = useState<string[]>([]);
  const c = cust.trim().toUpperCase();
  const m = mat.trim().toUpperCase();
  const customer = state.master.customers.find((x) => x.id === c);
  const material = state.master.materials.find((x) => x.id === m && x.type === 'finished');
  const q = Math.floor(Number(qty));
  const free = material ? available(state, material.id) : 0;

  const save = () => {
    const missing = [!customer && 'Sold-to party', !material && 'Material', !(q > 0) && 'Order quantity', !(Number(week) >= state.week) && 'Requested delivery week'].filter(Boolean) as string[];
    setBad(missing);
    if (missing.length) return say(`Fill in all required entry fields: ${missing.join(', ')}`, 'err');
    const r = run({ type: 'createSalesOrder', customerId: customer!.id, lines: [{ materialId: material!.id, qty: q }], requestedWeek: Math.floor(Number(week)) });
    if (!r.state) return say(r.error, 'err');
    const so = r.state.docs.salesOrders.at(-1)!;
    say(
      (so.confirmedQty ?? 0) < q
        ? `Sales order ${docNo(so.id)} saved. Only ${so.confirmedQty} of ${q} confirmed from stock.`
        : `Sales order ${docNo(so.id)} saved`,
      (so.confirmedQty ?? 0) < q ? 'warn' : 'ok',
    );
    open('home');
  };

  return (
    <>
      <AppHeader app="so-create" />
      <div className="wb-body">
        <Card title="Header">
          <div className="wb-form">
            <Field label="Sold-to party" required value={cust} onChange={setCust} bad={bad.includes('Sold-to party')} placeholder="F4 for value help" help={{ title: 'Select customer', items: () => customers(state) }} />
            <Field label="Name" readOnly value={customer?.name ?? ''} />
            <Field label="Requested delivery week" required value={week} onChange={setWeek} bad={bad.includes('Requested delivery week')} inputMode="numeric" hint={`Usual lead time: ${state.config.customerLeadWeeks} week(s)`} />
            <Field label="Sales area" readOnly value="RB10 Ridgeline Direct" />
          </div>
        </Card>
        <Card title="Item">
          <div className="wb-form">
            <Field label="Material" required value={mat} onChange={setMat} bad={bad.includes('Material')} placeholder="F4 for value help" help={{ title: 'Finished goods', items: () => finishedGoods(state) }} />
            <Field label="Description" readOnly value={material?.name ?? ''} />
            <Field label="Order quantity" required value={qty} onChange={setQty} bad={bad.includes('Order quantity')} inputMode="numeric" />
            <Field label="Net price" readOnly value={material ? money(material.salesPrice ?? 0) : ''} />
          </div>
          {material && (
            <p className="wb-hint" style={{ marginTop: 10 }}>
              Availability check: {free} available to promise now.{' '}
              {q > 0 && (q <= free ? <Pill tone="ok">Can confirm in full</Pill> : <Pill tone="warn">Short by {q - free}</Pill>)}
            </p>
          )}
        </Card>
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn primary onClick={save}>Save</Btn>
      </Bar>
    </>
  );
}

// ---------- Sales Orders list (VA05) ----------
export function SoList() {
  const { state, open } = useWb();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const orders = [...state.docs.salesOrders].reverse().filter((o) => filter === 'all' || o.status === 'open');
  return (
    <>
      <AppHeader app="so-list" />
      <div className="wb-body">
        <Card>
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn primary={filter === 'open'} onClick={() => setFilter('open')}>Open orders</Btn>
            <Btn primary={filter === 'all'} onClick={() => setFilter('all')}>All orders</Btn>
          </div>
        </Card>
        <Card title={`Sales orders (${orders.length})`}>
          {orders.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Sales order</th><th>Customer</th><th>Material</th><th className="n">Ordered</th><th className="n">Shipped</th><th>Wanted by</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {orders.map((so) => {
                    const st = soStatus(state, so);
                    return (
                      <tr key={so.id}>
                        <td>{docNo(so.id)}</td>
                        <td>{customerName(state, so.customerId)}</td>
                        <td>{so.lines.map((l) => materialName(state, l.materialId)).join(', ')}</td>
                        <td className="n">{orderQty(so)}</td>
                        <td className="n">{shippedQty(so)}</td>
                        <td>Week {so.requestedWeek}</td>
                        <td><Pill tone={st.tone}>{st.label}</Pill></td>
                        <td className="n">
                          <span style={{ display: 'inline-flex', gap: 6 }}>
                            {undeliveredQty(state, so) > 0 && <Btn onClick={() => open('dlv-create', so.id)}>Deliver</Btn>}
                            <Btn onClick={() => open('doc-flow', so.id)}>Flow</Btn>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">
              No sales orders. <button type="button" className="wb-link" onClick={() => open('so-create')}>Create one</button>
            </p>
          )}
        </Card>
      </div>
    </>
  );
}

// ---------- Create Outbound Delivery (VL01N) ----------
export function DlvCreate() {
  const { state, run, say, open, param } = useWb();
  const [ref, setRef] = useState(param ? docNo(param) : '');
  const [soId, setSoId] = useState<string | null>(param ?? null);
  const [qty, setQty] = useState('');
  const [bad, setBad] = useState(false);
  const so = state.docs.salesOrders.find((o) => o.id === soId);
  const line = so?.lines[0];
  const remaining = so ? undeliveredQty(state, so) : 0;
  const free = line ? available(state, line.materialId) : 0;
  const proposed = Math.min(remaining, Math.max(0, free));
  const openOrders = state.docs.salesOrders.filter((o) => undeliveredQty(state, o) > 0);

  const execute = () => {
    const id = parseDocNo(ref);
    const found = state.docs.salesOrders.find((o) => o.id === id);
    setQty('');
    if (!found) return setBad(true), setSoId(null), say(`Sales order ${ref.trim() || '(blank)'} does not exist`, 'err');
    setBad(false);
    setSoId(found.id);
    if (!undeliveredQty(state, found)) return say(`Sales order ${docNo(found.id)} needs no more deliveries`, 'warn');
    say(`Sales order ${docNo(found.id)} copied`, 'info');
  };

  const save = () => {
    if (!so) return say('Enter a sales order and press Execute first', 'err');
    const q = qty.trim() ? Math.floor(Number(qty)) : proposed;
    if (!(q > 0)) return say('Nothing can be picked: no stock is available for this order', 'err');
    const r = run({ type: 'createDelivery', salesOrderId: so.id, qty: q });
    if (!r.state) return say(r.error, 'err');
    const d = r.state.docs.deliveries.at(-1)!;
    say(`Outbound delivery ${docNo(d.id)} saved for ${q} ea. Post goods issue to ship it.`, q < remaining ? 'warn' : 'ok');
    open('dlv-gi', d.id);
  };

  return (
    <>
      <AppHeader app="dlv-create" />
      <div className="wb-body">
        <Card title="Reference">
          <div className="wb-form">
            <Field
              label="Sales order"
              required
              value={ref}
              onChange={setRef}
              bad={bad}
              placeholder="12…"
              help={{ title: 'Orders due for delivery', items: () => openOrders.map((o) => ({ key: docNo(o.id), label: `${customerName(state, o.customerId)} · ${undeliveredQty(state, o)} ea · week ${o.requestedWeek}` })) }}
            />
            <Field label="Shipping point" readOnly value="RB01 Ridgeline dock" />
            <Field label="Selection date" readOnly value={`Week ${state.week}`} />
          </div>
          <div style={{ marginTop: 12 }}>
            <Btn onClick={execute}>Execute</Btn>
          </div>
        </Card>
        {so && line && remaining > 0 && (
          <Card title="Item">
            <div className="wb-form">
              <Field label="Ship-to party" readOnly value={customerName(state, so.customerId)} />
              <Field label="Material" readOnly value={`${line.materialId} ${materialName(state, line.materialId)}`} />
              <Field label="Open quantity" readOnly value={units(remaining)} />
              <Field label="Available to pick" readOnly value={units(Math.max(0, free))} />
              <Field label="Delivery quantity" value={qty} onChange={setQty} inputMode="numeric" placeholder={String(proposed)} hint="Leave blank to pick everything available, up to the open quantity" />
              <Field label="Wanted by" readOnly value={`Week ${so.requestedWeek}`} />
            </div>
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn primary onClick={save}>Save</Btn>
      </Bar>
    </>
  );
}

// ---------- Post Goods Issue (VL02N) ----------
export function DlvGi() {
  const { state, run, say, open } = useWb();
  const deliveries = [...state.docs.deliveries].reverse();
  const post = (id: string) => {
    const r = run({ type: 'postGoodsIssue', deliveryId: id });
    if (!r.state) return say(r.error, 'err');
    say(`Goods issue posted for delivery ${docNo(id)}. Bill it in Create Billing Document.`, 'ok');
  };
  return (
    <>
      <AppHeader app="dlv-gi" />
      <div className="wb-body">
        <Card title={`Outbound deliveries (${deliveries.length})`}>
          {deliveries.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Delivery</th><th>Sales order</th><th>Customer</th><th className="n">Quantity</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td>{docNo(d.id)}</td>
                      <td>{docNo(d.soId)}</td>
                      <td>{customerName(state, d.customerId)}</td>
                      <td className="n">{d.lines.reduce((s, l) => s + l.qty, 0)}</td>
                      <td>
                        {d.goodsIssued ? (
                          <Pill tone="ok">{d.pod ? 'Delivered, POD signed' : `Shipped week ${d.giWeek}`}</Pill>
                        ) : (
                          <Pill tone="warn">Picked, not shipped</Pill>
                        )}
                      </td>
                      <td className="n">{!d.goodsIssued && <Btn primary onClick={() => post(d.id)}>Post goods issue</Btn>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">
              No deliveries. <button type="button" className="wb-link" onClick={() => open('dlv-create')}>Create one</button>
            </p>
          )}
          <p className="wb-hint" style={{ marginTop: 8 }}>Goods issue takes the units out of stock and books the cost of the goods sold. The customer signs a proof of delivery (POD) when they arrive.</p>
        </Card>
      </div>
    </>
  );
}

// ---------- Customer Claims (credit memo requests) ----------
const CLAIM_STATUS: Record<CustomerClaim['status'], { label: string; tone?: 'ok' | 'err' | 'warn' }> = {
  open: { label: 'Open', tone: 'warn' },
  approved: { label: 'Credit memo request', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'err' },
  credited: { label: 'Credited', tone: 'ok' },
};

export function Claims() {
  const { state, run, say } = useWb();
  const [qty, setQty] = useState<Record<string, string>>({});
  const claims = [...state.docs.claims].reverse();

  const approve = (c: CustomerClaim) => {
    const raw = qty[c.id]?.trim();
    const q = raw ? Math.floor(Number(raw)) : c.claimedQty;
    const r = run({ type: 'approveClaim', claimId: c.id, qty: q });
    if (!r.state) return say(r.error, 'err');
    say(`Credit memo request saved for ${q} ea on claim ${docNo(c.id)}. Bill it to issue the credit memo.`, 'ok');
  };
  const reject = (c: CustomerClaim) => {
    const r = run({ type: 'rejectClaim', claimId: c.id });
    if (!r.state) return say(r.error, 'err');
    say(`Claim ${docNo(c.id)} rejected`, 'warn');
  };

  return (
    <>
      <AppHeader app="claims" />
      <div className="wb-body">
        {claims.length ? (
          claims.map((c) => {
            const dlv = state.docs.deliveries.find((d) => d.id === c.deliveryId);
            const shipped = dlv?.lines.reduce((s, l) => s + l.qty, 0) ?? 0;
            const pod = dlv?.pod?.lines.find((l) => l.materialId === c.materialId);
            const dev = dlv ? podDeviation(dlv) : undefined;
            const st = CLAIM_STATUS[c.status];
            return (
              <Card key={c.id} title={`Claim ${docNo(c.id)} · ${customerName(state, c.customerId)}`}>
                <div className="wb-obj">
                  <div>Claim<b>{c.claimedQty} ea {c.reason}</b></div>
                  <div>Material<b>{materialName(state, c.materialId)}</b></div>
                  <div>Sales order<b>{docNo(c.soId)}</b></div>
                  <div>Status<b><Pill tone={st.tone}>{st.label}{c.approvedQty !== undefined ? `: ${c.approvedQty} ea` : ''}</Pill></b></div>
                </div>
                {c.text && <p className="wb-hint" style={{ marginTop: 8 }}>Customer wrote: “{c.text}”</p>}
                <div className="wb-scroll" style={{ marginTop: 10 }}>
                  <table>
                    <thead>
                      <tr><th>Proof of delivery</th><th className="n">Shipped</th><th className="n">Signed as received</th><th className="n">Signed as damaged</th></tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{dlv ? `Delivery ${docNo(dlv.id)}` : 'No delivery on record'}</td>
                        <td className="n">{dlv ? shipped : '–'}</td>
                        <td className="n">{pod ? pod.qtyReceived : '–'}</td>
                        <td className="n">{pod ? pod.qtyDamaged : '–'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {dev && (
                  <p className="wb-hint" style={{ marginTop: 6 }}>
                    The POD backs up {provableQty(state, c)} ea {c.reason}.
                  </p>
                )}
                {c.status === 'open' && (
                  <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                    <div style={{ width: 160 }}>
                      <Field label="Credit quantity" value={qty[c.id] ?? ''} onChange={(v) => setQty({ ...qty, [c.id]: v })} inputMode="numeric" placeholder={String(c.claimedQty)} />
                    </div>
                    <Btn negative onClick={() => reject(c)}>Reject claim</Btn>
                    <Btn primary onClick={() => approve(c)}>Create credit memo request</Btn>
                  </div>
                )}
              </Card>
            );
          })
        ) : (
          <Card><p className="wb-empty">No customer claims.</p></Card>
        )}
      </div>
    </>
  );
}

// ---------- Create Billing Document (VF01) ----------
export function BillCreate() {
  const { state, run, say, open } = useWb();
  const billed = new Set(state.docs.bills.filter((b) => b.kind === 'invoice').map((b) => b.deliveryId));
  const toBill = state.docs.deliveries.filter((d) => d.goodsIssued && !billed.has(d.id));
  const toCredit = state.docs.claims.filter((c) => c.status === 'approved');

  const bill = (deliveryId: string) => {
    const r = run({ type: 'createBilling', deliveryId });
    if (!r.state) return say(r.error, 'err');
    const b = r.state.docs.bills.at(-1)!;
    say(`Invoice ${docNo(b.id)} created for ${money(b.total)}`, 'ok');
  };
  const credit = (claimId: string) => {
    const r = run({ type: 'createCreditMemo', claimId });
    if (!r.state) return say(r.error, 'err');
    const b = r.state.docs.bills.at(-1)!;
    say(`Credit memo ${docNo(b.id)} created for ${money(b.total)}`, 'ok');
  };
  const price = (soId: string, materialId: string) =>
    state.docs.salesOrders.find((o) => o.id === soId)?.lines.find((l) => l.materialId === materialId)?.unitPrice ?? 0;

  return (
    <>
      <AppHeader app="bill-create" />
      <div className="wb-body">
        <Card title={`Deliveries to invoice (${toBill.length})`}>
          {toBill.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Delivery</th><th>Customer</th><th className="n">Quantity</th><th className="n">Net value</th><th /></tr>
                </thead>
                <tbody>
                  {toBill.map((d) => (
                    <tr key={d.id}>
                      <td>{docNo(d.id)}</td>
                      <td>{customerName(state, d.customerId)}</td>
                      <td className="n">{d.lines.reduce((s, l) => s + l.qty, 0)}</td>
                      <td className="n">{money(d.lines.reduce((s, l) => s + l.qty * price(d.soId, l.materialId), 0))}</td>
                      <td className="n"><Btn primary onClick={() => bill(d.id)}>Create invoice</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No shipped deliveries waiting for an invoice.</p>
          )}
        </Card>
        <Card title={`Credit memo requests (${toCredit.length})`}>
          {toCredit.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Claim</th><th>Customer</th><th className="n">Quantity</th><th className="n">Credit value</th><th /></tr>
                </thead>
                <tbody>
                  {toCredit.map((c) => (
                    <tr key={c.id}>
                      <td>{docNo(c.id)}</td>
                      <td>{customerName(state, c.customerId)}</td>
                      <td className="n">{c.approvedQty}</td>
                      <td className="n">{money((c.approvedQty ?? 0) * price(c.soId, c.materialId))}</td>
                      <td className="n"><Btn primary onClick={() => credit(c.id)}>Create credit memo</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">
              No approved claims. <button type="button" className="wb-link" onClick={() => open('claims')}>Review claims</button>
            </p>
          )}
        </Card>
      </div>
    </>
  );
}

// ---------- Customer open items (FBL5N) ----------
export function ArList() {
  const { state, open } = useWb();
  const bills = [...state.docs.bills].reverse();
  const openTotal = bills.filter((b) => !b.cleared).reduce((s, b) => s + (b.kind === 'invoice' ? b.total : -b.total), 0);
  return (
    <>
      <AppHeader app="ar" />
      <div className="wb-body">
        <Card title="Customer line items">
          <div className="wb-obj" style={{ marginBottom: 10 }}>
            <div>Open balance<b>{money(openTotal)}</b></div>
            <div>Payment terms<b>Net {state.config.customerPaymentWeeks} weeks</b></div>
          </div>
          {bills.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Document</th><th>Type</th><th>Customer</th><th className="n">Amount</th><th>Due</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {bills.map((b) => (
                    <tr key={b.id}>
                      <td>{docNo(b.id)}</td>
                      <td>{b.kind === 'invoice' ? 'Invoice' : 'Credit memo'}</td>
                      <td>{customerName(state, b.customerId)}</td>
                      <td className="n">{b.kind === 'invoice' ? money(b.total) : `−${money(b.total)}`}</td>
                      <td>{b.kind === 'invoice' ? `Week ${b.dueWeek}` : ''}</td>
                      <td>
                        {b.cleared ? (
                          <Pill tone="ok">{b.kind === 'invoice' ? `Paid week ${b.clearedWeek}` : `Settled week ${b.clearedWeek}`}</Pill>
                        ) : b.kind === 'invoice' && state.week > b.dueWeek ? (
                          <Pill tone="err">Overdue</Pill>
                        ) : (
                          <Pill tone="warn">Open</Pill>
                        )}
                      </td>
                      <td className="n"><Btn onClick={() => open('doc-flow', b.soId)}>Flow</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No customer invoices yet.</p>
          )}
          <p className="wb-hint" style={{ marginTop: 8 }}>Customers pay on the due week, less any credit memo still open on the same order.</p>
        </Card>
      </div>
    </>
  );
}
