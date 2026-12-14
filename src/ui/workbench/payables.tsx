import { useState } from 'react';
import { buildDocFlow, buildSalesFlow, customerName, receivedGoodQty, threeWayMatch, type FlowStatus, type SimState, type VendorInvoice } from '../../engine';
import { docNo, parseDocNo } from '../../courses/docNo';
import { cap, money, parseAmount, useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field, Pill } from './parts';

const vendorName = (s: SimState, id: string) => s.master.vendors.find((v) => v.id === id)?.name ?? id;
/** The supplier's own invoice number, as printed on their paper invoice. */
const supplierRef = (s: SimState, inv: VendorInvoice) =>
  vendorName(s, inv.vendorId).split(' ').map((w) => w[0]).join('').toUpperCase() + '-' + inv.id.split('-')[1];

const MATCH_LABEL: Record<string, { label: string; tone?: 'ok' | 'err' | 'warn' }> = {
  matched: { label: 'Ready to pay', tone: 'ok' },
  awaiting_receipt: { label: 'Waiting for goods receipt', tone: 'warn' },
  price_variance: { label: 'Blocked: price', tone: 'err' },
  qty_variance: { label: 'Blocked: quantity', tone: 'err' },
  disputed: { label: 'Disputed with supplier', tone: 'warn' },
};

export function InvPost() {
  const { state, run, say, open } = useWb();
  const [ref, setRef] = useState('');
  const [gross, setGross] = useState('');
  const [loaded, setLoaded] = useState<{ invoiceId: string; poId: string } | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [bad, setBad] = useState<string[]>([]);
  const inbox = state.docs.invoices.filter((i) => i.posted === false);
  const po = loaded ? state.docs.pos.find((p) => p.id === loaded.poId) : undefined;
  const received = po ? receivedGoodQty(state, po.id) : {};
  const hasGr = !!po && state.docs.receipts.some((r) => r.poId === po.id);

  const load = () => {
    const poId = parseDocNo(ref);
    const p = state.docs.pos.find((x) => x.id === poId);
    setLoaded(null);
    if (!p) return setBad(['ref']), say(`Purchase order ${ref.trim() || '(blank)'} does not exist`, 'err');
    const inv = state.docs.invoices.find((i) => i.poId === p.id && i.posted === false);
    if (!inv) {
      setBad(['ref']);
      return say(
        state.docs.invoices.some((i) => i.poId === p.id)
          ? `The invoice for PO ${docNo(p.id)} is already posted`
          : `No incoming invoice from the supplier for PO ${docNo(p.id)} yet`,
        'warn',
      );
    }
    setBad([]);
    const rec = receivedGoodQty(state, p.id);
    const gr = state.docs.receipts.some((r) => r.poId === p.id);
    setAmounts(Object.fromEntries(p.lines.map((l) => [l.materialId, (((gr ? rec[l.materialId] : l.qty) ?? 0) * l.unitPrice).toFixed(2)])));
    setLoaded({ invoiceId: inv.id, poId: p.id });
    say(`${p.lines.length} PO item${p.lines.length === 1 ? '' : 's'} proposed. Amounts come from the PO price; change them to what the supplier billed.`, 'info');
  };

  const itemTotal = Object.values(amounts).reduce((s, a) => s + (parseAmount(a) ?? 0), 0);
  const grossN = parseAmount(gross);
  const balance = Math.round(((grossN ?? 0) - itemTotal) * 100) / 100;

  const check = (): boolean => {
    if (!loaded || !po) return say('Enter the purchase order and load its items first', 'err'), false;
    if (grossN === null || grossN <= 0) return setBad(['gross']), say('Fill in all required entry fields: Gross amount', 'err'), false;
    setBad([]);
    if (balance !== 0) return say(`Balance is ${money(balance)}. The gross amount and the item amounts must agree.`, 'err'), false;
    return true;
  };

  /** What the match will say once posted, using the amounts entered. */
  const preview = () => {
    if (!po) return null;
    const lines = po.lines.map((l) => {
      const qty = hasGr ? received[l.materialId] ?? 0 : l.qty;
      const amt = parseAmount(amounts[l.materialId] ?? '') ?? 0;
      return { materialId: l.materialId, qty, unitPrice: qty ? amt / qty : 0 };
    });
    return threeWayMatch(po, hasGr ? received : null, { lines }, state.config.priceTolerance, (id) => state.master.materials.find((m) => m.id === id)?.name.toLowerCase() ?? id);
  };

  const simulate = () => {
    if (!check()) return;
    const m = preview()!;
    if (m.status === 'matched') say('Balance 0.00. The invoice matches the PO and goods receipt and can be posted.', 'ok');
    else if (m.status === 'awaiting_receipt') say('Balance 0.00. No goods receipt yet, so the invoice will wait for one before it can be paid.', 'warn');
    else say(`Balance 0.00. ${cap(m.notes[0])} The invoice will be blocked for payment.`, 'warn');
  };

  const post = () => {
    if (!check()) return;
    const r = run({ type: 'postInvoice', invoiceId: loaded!.invoiceId, amount: grossN! });
    if (!r.state) return say(r.error, 'err');
    const inv = r.state.docs.invoices.find((i) => i.id === loaded!.invoiceId)!;
    const n = docNo(inv.id);
    if (inv.matchStatus === 'matched') say(`Document ${n} was posted`, 'ok');
    else if (inv.matchStatus === 'awaiting_receipt') say(`Document ${n} was posted. Payment waits for the goods receipt.`, 'warn');
    else say(`Document ${n} was posted and blocked for payment: ${inv.matchStatus === 'price_variance' ? 'price variance' : 'quantity variance'}`, 'warn');
    open('home');
  };

  return (
    <>
      <AppHeader app="inv-post" />
      <div className="wb-body">
        <Card title={`Incoming invoices (${inbox.length})`}>
          {inbox.length ? (
            inbox.map((inv) => (
              <div key={inv.id} className="wb-paper">
                <div className="wb-obj">
                  <div>From<b>{vendorName(state, inv.vendorId)}</b></div>
                  <div>Their invoice no.<b>{supplierRef(state, inv)}</b></div>
                  <div>Your PO<b>{docNo(inv.poId)}</b></div>
                  <div>Invoice date<b>Week {inv.week}</b></div>
                  <div>Total due<b>{money(inv.total)}</b></div>
                </div>
                <div className="wb-hint" style={{ marginTop: 6 }}>
                  {inv.lines.map((l) => `${l.qty} × ${state.master.materials.find((m) => m.id === l.materialId)?.name} at ${money(l.unitPrice)}`).join('; ')}
                </div>
              </div>
            ))
          ) : (
            <p className="wb-empty">No paper invoices waiting. Suppliers send them when they deliver.</p>
          )}
        </Card>
        <Card title="Basic data">
          <div className="wb-form">
            <Field
              label="Purchase order"
              required
              value={ref}
              onChange={setRef}
              bad={bad.includes('ref')}
              placeholder="45…"
              help={{ title: 'POs with an incoming invoice', items: () => inbox.map((i) => ({ key: docNo(i.poId), label: vendorName(state, i.vendorId) })) }}
            />
            <Field label="Gross amount" required value={gross} onChange={setGross} bad={bad.includes('gross')} inputMode="decimal" placeholder="0.00" hint="As printed on the supplier's invoice" />
            <Field label="Invoice date" readOnly value={`Week ${state.week}`} />
          </div>
          <div style={{ marginTop: 12 }}>
            <Btn onClick={load}>Load PO items</Btn>
          </div>
        </Card>
        {po && (
          <Card title="PO reference">
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Material</th><th className="n">PO qty</th><th className="n">Received</th><th className="n">PO price</th><th className="n">Amount</th></tr>
                </thead>
                <tbody>
                  {po.lines.map((l) => (
                    <tr key={l.materialId}>
                      <td>{l.materialId}</td>
                      <td className="n">{l.qty}</td>
                      <td className="n">{hasGr ? received[l.materialId] ?? 0 : 'None yet'}</td>
                      <td className="n">{money(l.unitPrice)}</td>
                      <td className="n">
                        <input
                          className="wb-cell-input"
                          aria-label={`Amount for ${l.materialId}`}
                          inputMode="decimal"
                          value={amounts[l.materialId] ?? ''}
                          onChange={(e) => setAmounts((a) => ({ ...a, [l.materialId]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
              Balance <Pill tone={balance === 0 && grossN ? 'ok' : 'err'}>{money(balance)}</Pill>
            </p>
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn onClick={simulate}>Simulate</Btn>
        <Btn primary onClick={post}>Post</Btn>
      </Bar>
    </>
  );
}

export function InvBlocked() {
  const { state, run, say } = useWb();
  const [sel, setSel] = useState<string | null>(null);
  const list = state.docs.invoices.filter(
    (i) => !i.paid && i.posted !== false && (i.matchStatus === 'price_variance' || i.matchStatus === 'qty_variance' || i.matchStatus === 'disputed'),
  );
  const inv = list.find((i) => i.id === sel);
  const po = inv ? state.docs.pos.find((p) => p.id === inv.poId) : undefined;

  const dispute = () => {
    const r = run({ type: 'disputeInvoice', invoiceId: inv!.id });
    if (!r.state) return say(r.error, 'err');
    say(`Complaint sent to ${vendorName(state, inv!.vendorId)}. A corrected invoice is expected next week.`, 'ok');
  };
  const release = () => {
    const r = run({ type: 'payInvoice', invoiceId: inv!.id });
    if (!r.state) return say(r.error, 'err');
    setSel(null);
    say(`Invoice ${docNo(inv!.id)} released and paid as billed. You paid more than the PO allows.`, 'err');
  };

  return (
    <>
      <AppHeader app="inv-blocked" />
      <div className="wb-body">
        <Card title={`Blocked invoices (${list.length})`}>
          {list.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Invoice</th><th>Supplier</th><th>PO</th><th className="n">Amount</th><th>Reason</th></tr>
                </thead>
                <tbody>
                  {list.map((i) => (
                    <tr key={i.id} className={`click${i.id === sel ? ' sel' : ''}`} onClick={() => setSel(i.id)}>
                      <td><button type="button" className="wb-link" onClick={() => setSel(i.id)}>{docNo(i.id)}</button></td>
                      <td>{vendorName(state, i.vendorId)}</td>
                      <td>{docNo(i.poId)}</td>
                      <td className="n">{money(i.total)}</td>
                      <td><Pill tone={MATCH_LABEL[i.matchStatus].tone}>{MATCH_LABEL[i.matchStatus].label}</Pill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No blocked invoices.</p>
          )}
        </Card>
        {inv && po && (
          <Card title={`Invoice ${docNo(inv.id)}`}>
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Material</th><th className="n">Billed qty</th><th className="n">Received</th><th className="n">PO price</th><th className="n">Invoice price</th><th className="n">Difference</th></tr>
                </thead>
                <tbody>
                  {inv.lines.map((l) => {
                    const p = po.lines.find((x) => x.materialId === l.materialId);
                    const diff = p ? (l.unitPrice - p.unitPrice) / p.unitPrice : 0;
                    return (
                      <tr key={l.materialId}>
                        <td>{l.materialId}</td>
                        <td className="n">{l.qty}</td>
                        <td className="n">{receivedGoodQty(state, po.id)[l.materialId] ?? 0}</td>
                        <td className="n">{p ? money(p.unitPrice) : 'Not on PO'}</td>
                        <td className="n">{money(l.unitPrice)}</td>
                        <td className="n">{(diff * 100).toFixed(1)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="wb-hint" style={{ marginTop: 8 }}>
              {inv.matchNotes.map(cap).join(' ')} Price tolerance is {(state.config.priceTolerance * 100).toFixed(0)}%.
            </p>
            {inv.matchStatus !== 'disputed' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                <Btn primary onClick={dispute}>Dispute with supplier</Btn>
                <Btn negative onClick={release}>Release and pay as billed</Btn>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

export function PayRun() {
  const { state, run, say } = useWb();
  const [picked, setPicked] = useState<string[]>([]);
  const open = state.docs.invoices.filter((i) => !i.paid && i.posted !== false);
  const payable = open.filter((i) => i.matchStatus === 'matched');
  const held = open.length - payable.length;

  const pay = () => {
    if (!picked.length) return say('Select at least one invoice to pay', 'err');
    let paid = 0;
    let total = 0;
    for (const id of picked) {
      const r = run({ type: 'payInvoice', invoiceId: id });
      if (!r.state) return say(r.error, 'err');
      paid += 1;
      total += r.state.docs.invoices.find((i) => i.id === id)!.total;
    }
    setPicked([]);
    say(`Payment run finished: ${paid} invoice${paid === 1 ? '' : 's'} paid, ${money(total)}`, 'ok');
  };

  return (
    <>
      <AppHeader app="pay-run" />
      <div className="wb-body">
        <Card title={`Due for payment (${payable.length})`}>
          {payable.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Pay</th><th>Invoice</th><th>Supplier</th><th className="n">Amount</th><th>Terms</th><th>Due</th></tr>
                </thead>
                <tbody>
                  {payable.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Pay ${docNo(i.id)}`}
                          checked={picked.includes(i.id)}
                          onChange={(e) => setPicked((p) => (e.target.checked ? [...p, i.id] : p.filter((x) => x !== i.id)))}
                        />
                      </td>
                      <td>{docNo(i.id)}</td>
                      <td>{vendorName(state, i.vendorId)}</td>
                      <td className="n">{money(i.total)}</td>
                      <td>{state.master.vendors.find((v) => v.id === i.vendorId)?.paymentTerms}</td>
                      <td>
                        Week {i.dueWeek}
                        {i.discountWeek !== undefined && state.week <= i.discountWeek && <> · <Pill tone="ok">2% off until week {i.discountWeek}</Pill></>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">Nothing is ready to pay. Only invoices that pass the three-way match show up here.</p>
          )}
          {held > 0 && <p className="wb-hint" style={{ marginTop: 8 }}>{held} posted invoice{held === 1 ? ' is' : 's are'} held back (blocked, disputed or waiting for a receipt).</p>}
        </Card>
      </div>
      <Bar>
        <Btn primary onClick={pay} disabled={!payable.length}>Pay selected</Btn>
      </Bar>
    </>
  );
}

const FLOW_NAME: Record<string, string> = {
  requisition: 'Purchase requisition',
  po: 'Purchase order',
  shipment: 'Inbound delivery',
  receipt: 'Material document',
  invoice: 'Supplier invoice',
  payment: 'Payment',
  salesOrder: 'Sales order',
  delivery: 'Outbound delivery',
  goodsIssue: 'Goods issue',
  claim: 'Proof of delivery / claim',
  billing: 'Billing document',
  customerPayment: 'Incoming payment',
};
const FLOW_ICON: Record<FlowStatus, { cls: string; icon: string; tone?: 'ok' | 'err' | 'warn' }> = {
  done: { cls: '', icon: '✓', tone: 'ok' },
  waiting: { cls: 'warn', icon: '…', tone: 'warn' },
  late: { cls: 'warn', icon: '!', tone: 'warn' },
  blocked: { cls: 'err', icon: '!', tone: 'err' },
  problem: { cls: 'err', icon: '!', tone: 'err' },
  skipped: { cls: 'err', icon: '–', tone: 'err' },
  pending: { cls: 'no', icon: '' },
  cancelled: { cls: 'no', icon: '×' },
};

export function DocFlowApp() {
  const { state, say, param, open } = useWb();
  const [ref, setRef] = useState(param ? docNo(param) : '');
  const [docId, setDocId] = useState<string | null>(param ?? null);
  // A sales document leads to its sales order; a purchasing document to its purchase order.
  const soId = docId ? salesOrderFor(state, docId) : undefined;
  const sales = soId ? buildSalesFlow(state, soId) : undefined;
  const poFlow = !sales && docId ? buildDocFlow(state, purchaseOrderFor(state, docId) ?? docId) : undefined;
  const flow = sales
    ? { title: `Sales order ${docNo(sales.soId)}`, partyLabel: 'Customer', party: sales.customerName, summary: sales.summary, finished: sales.finished, steps: sales.steps }
    : poFlow
      ? { title: `PO ${docNo(poFlow.poId)}`, partyLabel: 'Supplier', party: poFlow.vendorName, summary: poFlow.summary, finished: poFlow.finished, steps: poFlow.steps }
      : undefined;

  const execute = () => {
    const id = parseDocNo(ref);
    if (!id || (!salesOrderFor(state, id) && !purchaseOrderFor(state, id))) return say(`Document ${ref.trim() || '(blank)'} does not exist`, 'err');
    setDocId(id);
  };

  return (
    <>
      <AppHeader app="doc-flow" title={flow ? `Document Flow: ${flow.title}` : undefined} />
      <div className="wb-body">
        <Card>
          <div className="wb-form">
            <Field
              label="Document number"
              required
              value={ref}
              onChange={setRef}
              placeholder="Order, delivery, invoice or billing document"
              help={{
                title: 'Orders',
                items: () => [
                  ...[...state.docs.salesOrders].reverse().map((o) => ({ key: docNo(o.id), label: `Sales order · ${customerName(state, o.customerId)}` })),
                  ...[...state.docs.pos].reverse().map((p) => ({ key: docNo(p.id), label: `Purchase order · ${vendorName(state, p.vendorId)}` })),
                ],
              }}
            />
          </div>
          <div style={{ marginTop: 12 }}>
            <Btn onClick={execute}>Show flow</Btn>
          </div>
        </Card>
        {flow && (
          <>
            <Card>
              <div className="wb-obj">
                <div>{flow.partyLabel}<b>{flow.party}</b></div>
                <div>Items<b>{flow.summary}</b></div>
                <div>Status<b>{flow.finished ? <Pill tone="ok">Complete</Pill> : <Pill tone="warn">In process</Pill>}</b></div>
              </div>
            </Card>
            <Card title="Related documents">
              <div className="wb-flow">
                {flow.steps.map((st) => {
                  const look = FLOW_ICON[st.status];
                  return (
                    <div key={st.kind} className="wb-fnode">
                      <div className={`wb-fic ${look.cls}`} aria-hidden>{look.icon}</div>
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {FLOW_NAME[st.kind]} {st.docId ? docNo(st.docId) : ''}
                        </div>
                        {st.detail && <div className="wb-hint">{cap(st.detail)}</div>}
                      </div>
                      <Pill tone={look.tone}>{st.label}</Pill>
                    </div>
                  );
                })}
              </div>
            </Card>
          </>
        )}
        {!flow && !state.docs.pos.length && !state.docs.salesOrders.length && (
          <p className="wb-empty">
            No purchase orders yet. <button type="button" className="wb-link" onClick={() => open('po-create')}>Create one</button>
          </p>
        )}
      </div>
    </>
  );
}

/** The purchase order behind any purchasing document. */
function purchaseOrderFor(state: SimState, id: string): string | undefined {
  return (
    state.docs.pos.find((p) => p.id === id)?.id ??
    state.docs.invoices.find((i) => i.id === id)?.poId ??
    state.docs.receipts.find((r) => r.id === id)?.poId ??
    state.docs.shipments.find((x) => x.id === id)?.poId ??
    state.docs.pos.find((p) => p.prId === id)?.id
  );
}

/** The sales order behind any sales document. */
function salesOrderFor(state: SimState, id: string): string | undefined {
  return (
    state.docs.salesOrders.find((o) => o.id === id)?.id ??
    state.docs.deliveries.find((d) => d.id === id)?.soId ??
    state.docs.bills.find((b) => b.id === id)?.soId ??
    state.docs.claims.find((c) => c.id === id)?.soId
  );
}
