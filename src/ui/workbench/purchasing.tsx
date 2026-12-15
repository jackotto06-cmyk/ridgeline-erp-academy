import { useState } from 'react';
import { getMaterial, type SimState } from '../../engine';
import { docNo, parseDocNo } from '../../courses/docNo';
import { money, useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field, Pill, type HelpItem } from './parts';

export const rawMaterials = (s: SimState): HelpItem[] =>
  s.master.materials.filter((m) => m.type === 'raw').map((m) => ({ key: m.id, label: m.name }));
export const suppliers = (s: SimState): HelpItem[] => s.master.vendors.map((v) => ({ key: v.id, label: v.name }));
const materialName = (s: SimState, id: string) => s.master.materials.find((m) => m.id === id)?.name;

const PR_STATUS: Record<string, { label: string; tone?: 'ok' | 'err' | 'warn' }> = {
  open: { label: 'Awaiting release', tone: 'warn' },
  approved: { label: 'Released', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'err' },
  converted: { label: 'PO created', tone: 'ok' },
};

export function PrCreate() {
  const { state, run, say, open } = useWb();
  const [mat, setMat] = useState('');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [bad, setBad] = useState<string[]>([]);
  const m = mat.trim().toUpperCase();

  const save = () => {
    const missing = [!materialName(state, m) && 'Material', !(Number(qty) > 0) && 'Quantity'].filter(Boolean) as string[];
    setBad(missing);
    if (missing.length) return say(`Fill in all required entry fields: ${missing.join(', ')}`, 'err');
    const r = run({ type: 'createRequisition', lines: [{ materialId: m, qty: Math.floor(Number(qty)) }], note: note || undefined });
    if (!r.state) return say(r.error, 'err');
    say(`Purchase requisition ${docNo(r.state.docs.prs.at(-1)!.id)} created`, 'ok');
    open('home');
  };

  return (
    <>
      <AppHeader app="pr-create" />
      <div className="wb-body">
        <Card title="Item">
          <div className="wb-form">
            <Field label="Material" required value={mat} onChange={setMat} bad={bad.includes('Material')} placeholder="F4 for value help" help={{ title: 'Select material', items: () => rawMaterials(state) }} />
            <Field label="Description" readOnly value={materialName(state, m) ?? ''} />
            <Field label="Quantity (ea)" required value={qty} onChange={setQty} bad={bad.includes('Quantity')} inputMode="numeric" />
            <Field label="Plant" readOnly value="RB01 Ridgeline Bikes" />
            <Field label="Valuation price" readOnly value={materialName(state, m) ? money(getMaterial(state, m).standardCost) : ''} hint="Standard cost, an estimate until a supplier is chosen" />
            <Field label="Note to purchasing" value={note} onChange={setNote} />
          </div>
        </Card>
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn primary onClick={save}>Save</Btn>
      </Bar>
    </>
  );
}

export function PrRelease() {
  const { state, run, say } = useWb();
  const prs = [...state.docs.prs].reverse();
  const act = (prId: string, approve: boolean) => {
    const r = run({ type: approve ? 'approveRequisition' : 'rejectRequisition', prId });
    if (!r.state) return say(r.error, 'err');
    say(`Purchase requisition ${docNo(prId)} ${approve ? 'released' : 'rejected'}`, approve ? 'ok' : 'warn');
  };
  return (
    <>
      <AppHeader app="pr-release" />
      <div className="wb-body">
        <Card title={`Requisitions (${prs.length})`}>
          {prs.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Requisition</th><th>Material</th><th className="n">Quantity</th><th className="n">Value</th><th>Week</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {prs.map((pr) => (
                    <tr key={pr.id}>
                      <td>{docNo(pr.id)}</td>
                      <td>{pr.lines.map((l) => `${l.materialId} ${materialName(state, l.materialId)}`).join(', ')}</td>
                      <td className="n">{pr.lines.reduce((s, l) => s + l.qty, 0)}</td>
                      <td className="n">{money(pr.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}</td>
                      <td>{pr.week}</td>
                      <td><Pill tone={PR_STATUS[pr.status].tone}>{PR_STATUS[pr.status].label}</Pill></td>
                      <td className="n">
                        {pr.status === 'open' && (
                          <span style={{ display: 'inline-flex', gap: 6 }}>
                            <Btn onClick={() => act(pr.id, false)} negative>Reject</Btn>
                            <Btn primary onClick={() => act(pr.id, true)}>Release</Btn>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No requisitions. Create one in Create Purchase Requisition.</p>
          )}
        </Card>
      </div>
    </>
  );
}

export function PoCreate() {
  const { state, run, say, open } = useWb();
  const [vend, setVend] = useState('');
  const [prRef, setPrRef] = useState('');
  const [mat, setMat] = useState('');
  const [qty, setQty] = useState('');
  const [bad, setBad] = useState<string[]>([]);

  const v = state.master.vendors.find((x) => x.id === vend.trim().toUpperCase());
  const m = mat.trim().toUpperCase();
  const price = v?.prices[m];
  const releasable = state.docs.prs.filter((p) => p.status === 'approved');

  const pickPr = (text: string) => {
    setPrRef(text);
    const pr = state.docs.prs.find((p) => p.id === parseDocNo(text));
    if (pr && pr.lines[0]) {
      setMat(pr.lines[0].materialId);
      setQty(String(pr.lines[0].qty));
    }
  };

  const check = (): boolean => {
    const missing = [!vend.trim() && 'Supplier', !m && 'Material', !(Number(qty) > 0) && 'Quantity'].filter(Boolean) as string[];
    setBad(missing);
    if (missing.length) return say(`Fill in all required entry fields: ${missing.join(', ')}`, 'err'), false;
    if (!v) return setBad(['Supplier']), say(`Supplier ${vend.trim().toUpperCase()} does not exist`, 'err'), false;
    if (!materialName(state, m)) return setBad(['Material']), say(`Material ${m} does not exist`, 'err'), false;
    if (price === undefined) return setBad(['Material']), say(`No purchasing info record: ${v.name} does not sell ${m}. Choose another supplier.`, 'err'), false;
    if (prRef.trim()) {
      const pr = state.docs.prs.find((p) => p.id === parseDocNo(prRef));
      if (!pr) return setBad(['Requisition']), say(`Purchase requisition ${prRef.trim()} does not exist`, 'err'), false;
      if (pr.status !== 'approved') return setBad(['Requisition']), say(`Purchase requisition ${docNo(pr.id)} is not released`, 'err'), false;
    }
    return true;
  };

  const save = () => {
    if (!check()) return;
    const prId = prRef.trim() ? parseDocNo(prRef)! : undefined;
    const r = run({ type: 'createPurchaseOrder', vendorId: v!.id, lines: [{ materialId: m, qty: Math.floor(Number(qty)) }], prId });
    if (!r.state) return say(r.error, 'err');
    const po = r.state.docs.pos.at(-1)!;
    say(
      prId
        ? `Standard PO created under the number ${docNo(po.id)}`
        : `Standard PO created under the number ${docNo(po.id)}. No requisition reference: this counts as maverick buying.`,
      prId ? 'ok' : 'warn',
    );
    open('home');
  };

  return (
    <>
      <AppHeader app="po-create" />
      <div className="wb-body">
        <Card title="Header">
          <div className="wb-form">
            <Field label="Supplier" required value={vend} onChange={setVend} bad={bad.includes('Supplier')} placeholder="F4 for value help" help={{ title: 'Select supplier', items: () => suppliers(state) }} />
            <Field label="Supplier name" readOnly value={v?.name ?? ''} />
            <Field label="Purchasing org." readOnly value="RB10 Ridgeline purchasing" />
            <Field label="Payment terms" readOnly value={v?.paymentTerms ?? ''} hint="Copied from the supplier master" />
          </div>
        </Card>
        <Card title="Item">
          <div className="wb-form">
            <Field
              label="Requisition"
              value={prRef}
              onChange={pickPr}
              bad={bad.includes('Requisition')}
              placeholder="Optional, F4"
              hint="Referencing an approved requisition copies its material and quantity"
              help={{ title: 'Released requisitions', items: () => releasable.map((p) => ({ key: docNo(p.id), label: p.lines.map((l) => `${l.qty} × ${materialName(state, l.materialId)}`).join(', ') })) }}
            />
            <Field label="Material" required value={mat} onChange={setMat} bad={bad.includes('Material')} help={{ title: 'Select material', items: () => rawMaterials(state) }} />
            <Field label="Quantity (ea)" required value={qty} onChange={setQty} bad={bad.includes('Quantity')} inputMode="numeric" />
            <Field label="Net price" readOnly value={price !== undefined ? money(price) : ''} hint="From the supplier's price list" />
            <Field label="Delivery" readOnly value={v ? `Week ${state.week + v.leadTimeWeeks}` : ''} hint={v ? `Lead time ${v.leadTimeWeeks} wk` : undefined} />
            <Field label="Plant" readOnly value="RB01" />
          </div>
        </Card>
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn onClick={() => check() && say('No messages issued during check', 'ok')}>Check</Btn>
        <Btn primary onClick={save}>Save</Btn>
      </Bar>
    </>
  );
}

const PO_STATUS: Record<string, { label: string; tone?: 'ok' | 'err' | 'warn' }> = {
  open: { label: 'Ordered' },
  shipped: { label: 'On the dock', tone: 'warn' },
  received: { label: 'Received', tone: 'ok' },
  closed: { label: 'Closed', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'err' },
};

export function PoList() {
  const { state, open } = useWb();
  const [supplier, setSupplier] = useState('');
  const pos = [...state.docs.pos].reverse().filter((p) => !supplier || p.vendorId === supplier);
  return (
    <>
      <AppHeader app="po-list" />
      <div className="wb-body">
        <Card>
          <div className="wb-form">
            <div>
              <label htmlFor="wb-po-sup">Supplier</label>
              <div className="wb-fld">
                <select id="wb-po-sup" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                  <option value="">All suppliers</option>
                  {state.master.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </div>
            </div>
          </div>
        </Card>
        <Card title={`Purchase orders (${pos.length})`}>
          {pos.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Purchase order</th><th>Supplier</th><th>Material</th><th className="n">Quantity</th><th className="n">Net value</th><th>Ordered</th><th>Promised</th><th>Delivery</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {pos.map((po) => (
                    <tr key={po.id} className="click" onClick={() => open('doc-flow', po.id)}>
                      <td><button type="button" className="wb-link" onClick={() => open('doc-flow', po.id)}>{docNo(po.id)}</button></td>
                      <td>{state.master.vendors.find((v) => v.id === po.vendorId)?.name}</td>
                      <td>{po.lines.map((l) => l.materialId).join(', ')}</td>
                      <td className="n">{po.lines.reduce((s, l) => s + l.qty, 0)}</td>
                      <td className="n">{money(po.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}</td>
                      <td>Week {po.week}</td>
                      <td>Week {po.dueWeek}</td>
                      <td>Week {po.expectedWeek}</td>
                      <td><Pill tone={PO_STATUS[po.status].tone}>{PO_STATUS[po.status].label}</Pill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No purchase orders yet.</p>
          )}
        </Card>
      </div>
    </>
  );
}
