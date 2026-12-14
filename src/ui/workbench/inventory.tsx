import { useState } from 'react';
import { movementType, onOrder, type StockType } from '../../engine';
import { docNo, parseDocNo } from '../../courses/docNo';
import { useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field, Select } from './parts';

export const STOCK_TYPES: { value: StockType; label: string }[] = [
  { value: 'unrestricted', label: 'Unrestricted use' },
  { value: 'quality', label: 'Quality inspection' },
  { value: 'blocked', label: 'Blocked stock' },
];
const stockLabel = (t: StockType) => STOCK_TYPES.find((x) => x.value === t)!.label;

export function GrPost() {
  const { state, run, say, open } = useWb();
  const [ref, setRef] = useState('');
  const [shipmentId, setShipmentId] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [bad, setBad] = useState(false);
  const [stockType, setStockType] = useState<StockType>('unrestricted');
  const shipment = state.docs.shipments.find((s) => s.id === shipmentId);
  const waiting = state.docs.pos.filter((p) => state.docs.shipments.some((s) => s.poId === p.id && !s.received));

  const execute = () => {
    const poId = parseDocNo(ref);
    const po = state.docs.pos.find((p) => p.id === poId);
    setShipmentId(null);
    setOk(false);
    if (!po) return setBad(true), say(`Purchase order ${ref.trim() || '(blank)'} does not exist`, 'err');
    setBad(false);
    const shp = state.docs.shipments.find((s) => s.poId === po.id && !s.received);
    if (!shp) {
      if (state.docs.receipts.some((r) => r.poId === po.id)) return say(`Goods for PO ${docNo(po.id)} are already received`, 'warn');
      return say(`No delivery on the dock for PO ${docNo(po.id)} yet. It is expected in week ${po.expectedWeek}.`, 'warn');
    }
    setShipmentId(shp.id);
    say(`PO ${docNo(po.id)} copied: ${shp.lines.length} item${shp.lines.length === 1 ? '' : 's'}`, 'info');
  };

  const post = () => {
    if (!shipment) return say('Enter a purchase order and press Execute first', 'err');
    if (!ok) return say('Set the Item OK indicator before posting', 'warn');
    const r = run({ type: 'postGoodsReceipt', shipmentId: shipment.id, stockType });
    if (!r.state) return say(r.error, 'err');
    const gr = r.state.docs.receipts.at(-1)!;
    const damaged = gr.lines.reduce((s, l) => s + l.qtyDamaged, 0);
    say(
      damaged
        ? `Material document ${docNo(gr.id)} posted. ${damaged} damaged unit(s) set aside, not put into stock.`
        : stockType === 'unrestricted'
          ? `Material document ${docNo(gr.id)} posted`
          : `Material document ${docNo(gr.id)} posted to ${stockLabel(stockType).toLowerCase()}`,
      damaged ? 'warn' : 'ok',
    );
    open('home');
  };

  return (
    <>
      <AppHeader app="gr-post" />
      <div className="wb-body">
        <Card title="Reference">
          <div className="wb-form">
            <Field
              label="Purchase order"
              required
              value={ref}
              onChange={setRef}
              bad={bad}
              placeholder="45…"
              help={{ title: 'POs with goods on the dock', items: () => waiting.map((p) => ({ key: docNo(p.id), label: state.master.vendors.find((v) => v.id === p.vendorId)?.name ?? '' })) }}
            />
            <Field label="Movement type" readOnly value="101 Goods receipt for PO" />
            <Select label="Stock type" value={stockType} onChange={(v) => setStockType(v as StockType)} options={STOCK_TYPES} />
            <Field label="Posting date" readOnly value={`Week ${state.week}`} />
          </div>
          <div style={{ marginTop: 12 }}>
            <Btn onClick={execute}>Execute</Btn>
          </div>
        </Card>
        {shipment && (
          <Card title="Items">
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Item OK</th><th>Material</th><th className="n">Delivered</th><th className="n">Damaged</th><th className="n">Into stock</th><th>Stock type</th></tr>
                </thead>
                <tbody>
                  {shipment.lines.map((l) => (
                    <tr key={l.materialId}>
                      <td><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} aria-label="Item OK" /></td>
                      <td>{l.materialId} {state.master.materials.find((m) => m.id === l.materialId)?.name}</td>
                      <td className="n">{l.qtyShipped}</td>
                      <td className="n">{l.qtyDamaged}</td>
                      <td className="n">{l.qtyShipped - l.qtyDamaged}</td>
                      <td>{stockLabel(stockType)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn primary onClick={post}>Post</Btn>
      </Bar>
    </>
  );
}

export function Stock() {
  const { state } = useWb();
  const ordered = onOrder(state);
  const dock: Record<string, number> = {};
  for (const s of state.docs.shipments.filter((x) => !x.received)) for (const l of s.lines) dock[l.materialId] = (dock[l.materialId] ?? 0) + l.qtyShipped;
  return (
    <>
      <AppHeader app="stock" />
      <div className="wb-body">
        <Card title="Plant RB01, all storage locations">
          <div className="wb-scroll">
            <table>
              <thead>
                <tr><th>Material</th><th>Description</th><th className="n">Unrestricted</th><th className="n">Quality inspection</th><th className="n">Blocked</th><th className="n">Picked for delivery</th><th className="n">On the dock (not posted)</th><th className="n">On order</th></tr>
              </thead>
              <tbody>
                {state.master.materials.map((m) => (
                  <tr key={m.id}>
                    <td>{m.id}</td>
                    <td>{m.name}</td>
                    <td className="n">{state.inventory[m.id]?.onHand ?? 0}</td>
                    <td className="n">{state.inventory[m.id]?.quality ?? 0}</td>
                    <td className="n">{state.inventory[m.id]?.blocked ?? 0}</td>
                    <td className="n">{state.inventory[m.id]?.reserved ?? 0}</td>
                    <td className="n">{dock[m.id] ?? 0}</td>
                    <td className="n">{(ordered[m.id] ?? 0) - (dock[m.id] ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="wb-hint" style={{ marginTop: 8 }}>
            Only unrestricted stock can be used to build or ship. Quality inspection and blocked stock count in the value of
            inventory but wait for a decision. Picked units are part of unrestricted stock, set aside for a delivery. Goods on the
            dock are not usable until a goods receipt is posted.
          </p>
        </Card>
      </div>
    </>
  );
}

// ---------- Transfer Stock (MIGO transfer posting) ----------
const SCRAP = 'scrap';

export function StockMove() {
  const { state, run, say, open } = useWb();
  const [mat, setMat] = useState('');
  const [from, setFrom] = useState<StockType>('quality');
  const [to, setTo] = useState<StockType | typeof SCRAP>('unrestricted');
  const [qty, setQty] = useState('');
  const [bad, setBad] = useState<string[]>([]);
  const m = mat.trim().toUpperCase();
  const material = state.master.materials.find((x) => x.id === m);
  const rec = material ? state.inventory[material.id] : undefined;
  const have = !rec ? 0 : from === 'unrestricted' ? rec.onHand - rec.reserved : from === 'quality' ? rec.quality ?? 0 : rec.blocked ?? 0;
  const mt = to === SCRAP ? movementType(from) : from === to ? '' : movementType(from, to);
  const moves = [...state.docs.movements].reverse().slice(0, 8);

  const post = () => {
    const q = Math.floor(Number(qty));
    const missing = [!material && 'Material', !(q > 0) && 'Quantity'].filter(Boolean) as string[];
    setBad(missing);
    if (missing.length) return say(`Fill in all required entry fields: ${missing.join(', ')}`, 'err');
    if (to !== SCRAP && from === to) return say('Choose two different stock types', 'err');
    const r = run(to === SCRAP ? { type: 'scrapStock', materialId: material!.id, qty: q, from } : { type: 'transferStock', materialId: material!.id, qty: q, from, to });
    if (!r.state) return say(r.error, 'err');
    const doc = r.state.docs.movements.at(-1)!;
    say(`Material document ${docNo(doc.id)} posted (movement type ${doc.movementType})`, to === SCRAP ? 'warn' : 'ok');
    setQty('');
  };

  return (
    <>
      <AppHeader app="stock-move" />
      <div className="wb-body">
        <Card title="Transfer posting">
          <div className="wb-form">
            <Field
              label="Material"
              required
              value={mat}
              onChange={setMat}
              bad={bad.includes('Material')}
              placeholder="F4 for value help"
              help={{ title: 'Select material', items: () => state.master.materials.map((x) => ({ key: x.id, label: x.name })) }}
            />
            <Field label="Description" readOnly value={material?.name ?? ''} />
            <Select label="From stock type" value={from} onChange={(v) => setFrom(v as StockType)} options={STOCK_TYPES} />
            <Select
              label="To"
              value={to}
              onChange={(v) => setTo(v as StockType | typeof SCRAP)}
              options={[...STOCK_TYPES, { value: SCRAP, label: 'Scrap (write off)' }]}
            />
            <Field label="Quantity (ea)" required value={qty} onChange={setQty} bad={bad.includes('Quantity')} inputMode="numeric" hint={material ? `${have} in ${stockLabel(from).toLowerCase()}` : undefined} />
            <Field label="Movement type" readOnly value={mt} hint="Set by the From and To choices" />
          </div>
        </Card>
        <Card title="Recent stock movements">
          {moves.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Document</th><th>Movement</th><th>Material</th><th className="n">Quantity</th><th>From</th><th>To</th><th>Week</th></tr>
                </thead>
                <tbody>
                  {moves.map((x) => (
                    <tr key={x.id}>
                      <td>{docNo(x.id)}</td>
                      <td>{x.movementType}</td>
                      <td>{state.master.materials.find((y) => y.id === x.materialId)?.name ?? x.materialId}</td>
                      <td className="n">{x.qty}</td>
                      <td>{stockLabel(x.from)}</td>
                      <td>{x.to ? stockLabel(x.to) : 'Scrapped'}</td>
                      <td>{x.week}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No transfer postings yet.</p>
          )}
        </Card>
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Cancel</Btn>
        <Btn primary onClick={post}>Post</Btn>
      </Bar>
    </>
  );
}
