import { useState } from 'react';
import { onOrder } from '../../engine';
import { docNo, parseDocNo } from '../../courses/docNo';
import { useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field } from './parts';

export function GrPost() {
  const { state, run, say, open } = useWb();
  const [ref, setRef] = useState('');
  const [shipmentId, setShipmentId] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [bad, setBad] = useState(false);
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
    const r = run({ type: 'postGoodsReceipt', shipmentId: shipment.id });
    if (!r.state) return say(r.error, 'err');
    const gr = r.state.docs.receipts.at(-1)!;
    const damaged = gr.lines.reduce((s, l) => s + l.qtyDamaged, 0);
    say(
      damaged
        ? `Material document ${docNo(gr.id)} posted. ${damaged} damaged unit(s) set aside, not put into stock.`
        : `Material document ${docNo(gr.id)} posted`,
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
                      <td>Unrestricted use</td>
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
                <tr><th>Material</th><th>Description</th><th className="n">Unrestricted</th><th className="n">On the dock (not posted)</th><th className="n">On order</th></tr>
              </thead>
              <tbody>
                {state.master.materials.map((m) => (
                  <tr key={m.id}>
                    <td>{m.id}</td>
                    <td>{m.name}</td>
                    <td className="n">{state.inventory[m.id]?.onHand ?? 0}</td>
                    <td className="n">{dock[m.id] ?? 0}</td>
                    <td className="n">{(ordered[m.id] ?? 0) - (dock[m.id] ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="wb-hint" style={{ marginTop: 8 }}>Goods on the dock are not usable until a goods receipt is posted.</p>
        </Card>
      </div>
    </>
  );
}
