import { useState } from 'react';
import {
  hasView,
  leadTimeOf,
  planningOf,
  procurementKind,
  sourceVendor,
  stockRequirements,
  MATERIAL_VIEWS,
  type LotSizing,
  type MaterialView,
  type MrpType,
  type PaymentTerms,
  type PlanningParams,
  type SimState,
} from '../../engine';
import { docNo } from '../../courses/docNo';
import { cap, money, parseAmount, useWb } from './context';
import { AppHeader, Bar, Btn, Card, Field, Pill, Select, type HelpItem } from './parts';
import { suppliers } from './purchasing';

const allMaterials = (s: SimState): HelpItem[] => s.master.materials.map((m) => ({ key: m.id, label: m.name }));
const finishedGoods = (s: SimState): HelpItem[] =>
  s.master.materials.filter((m) => s.master.boms.some((b) => b.parentId === m.id)).map((m) => ({ key: m.id, label: m.name }));
const findMaterial = (s: SimState, id: string) => s.master.materials.find((m) => m.id === id.trim().toUpperCase());
const lastEvent = (s: SimState) => s.events.at(-1)?.text ?? '';

export const MRP_TYPES: { value: MrpType; label: string }[] = [
  { value: 'PD', label: 'PD  MRP (net requirements)' },
  { value: 'VB', label: 'VB  Reorder point planning' },
  { value: 'ND', label: 'ND  No planning' },
];
export const LOT_SIZES: { value: LotSizing; label: string }[] = [
  { value: 'EX', label: 'EX  Lot for lot' },
  { value: 'FX', label: 'FX  Fixed lot size' },
];
const VIEW_LABEL: Record<MaterialView, string> = { purchasing: 'Purchasing', mrp: 'MRP', accounting: 'Accounting', sales: 'Sales' };
const TERMS: { value: PaymentTerms; label: string }[] = [
  { value: 'NET30', label: 'NET30  Due in 30 days' },
  { value: 'NET15', label: 'NET15  Due in 15 days' },
  { value: '2/10NET30', label: '2/10NET30  2% off within 10 days' },
];

/** Whole number or blank. Blank clears the value. */
const qtyOrNull = (text: string): number | null | 'bad' => {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 'bad';
};

// ---------------------------------------------------------------- MRP run

export function MrpRunApp() {
  const { state, run, say, open, param } = useWb();
  const [mat, setMat] = useState(param ?? '');
  const [bad, setBad] = useState(false);
  const [ran, setRan] = useState(false);
  const m = findMaterial(state, mat);
  const last = state.mrpRuns.at(-1);

  const execute = () => {
    if (mat.trim() && !m) return setBad(true), say(`Material ${mat.trim().toUpperCase()} does not exist`, 'err');
    setBad(false);
    const r = run({ type: 'runMrp', materialId: m?.id });
    if (!r.state) return say(r.error, 'err');
    const res = r.state.mrpRuns.at(-1)!;
    setRan(true);
    say(`Planning run done: ${res.plannedOrders} planned order${res.plannedOrders === 1 ? '' : 's'} proposed`, res.messages.some((x) => /past/i.test(x)) ? 'warn' : 'ok');
  };

  const plos = state.docs.plannedOrders.filter((p) => p.status === 'open' && (!m || p.materialId === m.id || !mat.trim()));

  return (
    <>
      <AppHeader app="mrp-run" />
      <div className="wb-body">
        <Card title="Scope of planning">
          <div className="wb-form">
            <Field label="Plant" readOnly value="RB01 Ridgeline Bikes" />
            <Field
              label="Material"
              value={mat}
              onChange={setMat}
              bad={bad}
              placeholder="Blank = total planning"
              hint={m ? m.name : 'Leave blank to plan every material, finished bikes first'}
              help={{ title: 'Select material', items: () => allMaterials(state) }}
            />
            <Field label="Planning horizon" readOnly value={`${state.config.mrpHorizonWeeks ?? 8} weeks, to week ${state.week + (state.config.mrpHorizonWeeks ?? 8)}`} />
            <Field label="Processing key" readOnly value="NETCH  Net change, delete and recreate planned orders" />
          </div>
          <div style={{ marginTop: 12 }}>
            <Btn primary onClick={execute}>Execute</Btn>
          </div>
        </Card>
        {ran && last && (
          <Card title={`Planning run, week ${last.week}`}>
            {last.messages.length ? (
              <ul className="wb-list">
                {last.messages.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            ) : (
              <p className="wb-empty">No exception messages.</p>
            )}
          </Card>
        )}
        <Card title={`Open planned orders (${plos.length})`}>
          {plos.length ? (
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Planned order</th><th>Material</th><th>Procurement</th><th className="n">Quantity</th><th>Start</th><th>Available</th><th>Exception</th><th /></tr>
                </thead>
                <tbody>
                  {plos.map((p) => (
                    <tr key={p.id}>
                      <td>{docNo(p.id)}</td>
                      <td>{p.materialId} {state.master.materials.find((x) => x.id === p.materialId)?.name}</td>
                      <td>{p.kind === 'purchase' ? 'External (buy)' : 'In-house (build)'}</td>
                      <td className="n">{p.qty}</td>
                      <td>Week {p.startWeek}</td>
                      <td>Week {p.week}</td>
                      <td>{p.exception ? <Pill tone="warn">{p.exception}</Pill> : ''}</td>
                      <td className="n"><Btn onClick={() => open('mrp-list', p.materialId)}>MRP list</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="wb-empty">No open planned orders. Execute a planning run.</p>
          )}
        </Card>
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Back</Btn>
        <Btn onClick={() => open('mrp-list', m?.id)}>Stock/Requirements List</Btn>
      </Bar>
    </>
  );
}

// ---------------------------------------------------------------- Stock/requirements list

export function MrpList() {
  const { state, run, say, open, param } = useWb();
  const [mat, setMat] = useState(param ?? '');
  const m = findMaterial(state, mat);

  const convert = (id: string) => {
    const r = run({ type: 'convertPlannedOrder', plannedOrderId: id });
    if (!r.state) return say(r.error, 'err');
    const plo = r.state.docs.plannedOrders.find((p) => p.id === id);
    if (plo?.kind === 'production') {
      const po = r.state.docs.productionOrders.find((p) => p.plannedOrderId === id)!;
      return say(`Planned order ${docNo(id)} converted: production order ${docNo(po.id)} created. Release it in PROD-LIST`, 'ok');
    }
    say(`Planned order ${docNo(id)} converted: purchase requisition ${docNo(r.state.docs.prs.at(-1)!.id)} created`, 'ok');
  };
  const replan = () => {
    if (!m) return;
    const r = run({ type: 'runMrp', materialId: m.id });
    if (!r.state) return say(r.error, 'err');
    const n = r.state.mrpRuns.at(-1)!.plannedOrders;
    say(`Single-item planning done: ${n} planned order${n === 1 ? '' : 's'}`, 'ok');
  };

  const p = m && planningOf(m);
  const rows = m ? stockRequirements(state, m.id) : [];
  const vendor = m && procurementKind(state, m.id) === 'purchase' ? sourceVendor(state, m.id) : undefined;

  return (
    <>
      <AppHeader app="mrp-list" />
      <div className="wb-body">
        <Card title="Material">
          <div className="wb-form">
            <Field label="Material" required value={mat} onChange={setMat} bad={!!mat.trim() && !m} placeholder="F4 for value help" help={{ title: 'Select material', items: () => allMaterials(state) }} />
            <Field label="Description" readOnly value={m?.name ?? ''} />
            {m && p && (
              <>
                <Field label="MRP type" readOnly value={hasView(m, 'mrp') ? MRP_TYPES.find((x) => x.value === p.mrpType)!.label : 'No MRP view'} />
                <Field label="Safety stock" readOnly value={String(p.safetyStock)} />
                {p.mrpType === 'VB' && <Field label="Reorder point" readOnly value={String(p.reorderPoint)} />}
                <Field label="Lot size" readOnly value={p.lotSizing === 'FX' ? `FX, ${p.fixedLotSize} ea` : 'EX, lot for lot'} />
                <Field
                  label="Procurement"
                  readOnly
                  value={procurementKind(state, m.id) === 'production' ? 'E  In-house production' : `F  External, ${vendor?.name ?? 'no supplier'}`}
                  hint={`Lead time ${leadTimeOf(state, m.id)} wk`}
                />
              </>
            )}
          </div>
        </Card>
        {m && (
          <Card title={`Stock/requirements list, week ${state.week}`}>
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Week</th><th>MRP element</th><th>MRP element data</th><th className="n">Receipt/reqmt</th><th className="n">Available qty</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.week}</td>
                      <td>{r.element}</td>
                      <td>
                        {r.docId ? docNo(r.docId) : ''} {r.note ?? ''}
                        {r.plannedOrder?.exception && <> <Pill tone="warn">{r.plannedOrder.exception}</Pill></>}
                      </td>
                      <td className="n">{r.kind === 'stock' ? '' : r.qty > 0 ? `+${r.qty}` : r.qty}</td>
                      <td className={`n${r.available < 0 || (p && r.available < p.safetyStock) ? ' short' : ''}`}>{r.available}</td>
                      <td className="n">
                        {r.plannedOrder?.status === 'open' &&
                          (r.plannedOrder.kind === 'purchase' ? (
                            <Btn onClick={() => convert(r.plannedOrder!.id)}>Convert to req.</Btn>
                          ) : state.config.productionOrders ? (
                            <Btn onClick={() => convert(r.plannedOrder!.id)}>Convert to prod. order</Btn>
                          ) : (
                            <span className="wb-hint">Assembled automatically here</span>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="wb-hint" style={{ marginTop: 8 }}>
              Requirements are negative, receipts positive. A red available quantity is below safety stock or short. Planned orders are
              MRP's proposals: run MRP again and it replaces them, so convert the ones you want to keep.
            </p>
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Back</Btn>
        {m && <Btn onClick={() => open('mat-change', m.id)}>Change material</Btn>}
        {m && <Btn primary onClick={replan}>Plan this material</Btn>}
      </Bar>
    </>
  );
}

// ---------------------------------------------------------------- BOM

export function BomDisplay() {
  const { state, open, param } = useWb();
  const [mat, setMat] = useState(param ?? 'BIKE-CITY');
  const m = findMaterial(state, mat);
  const bom = m && state.master.boms.find((b) => b.parentId === m.id);
  return (
    <>
      <AppHeader app="bom" />
      <div className="wb-body">
        <Card title="Header">
          <div className="wb-form">
            <Field label="Material" required value={mat} onChange={setMat} bad={!!mat.trim() && !bom} help={{ title: 'Materials with a BOM', items: () => finishedGoods(state) }} />
            <Field label="Description" readOnly value={m?.name ?? ''} />
            <Field label="Plant" readOnly value="RB01" />
            <Field label="BOM usage" readOnly value="1  Production" />
            <Field label="Base quantity" readOnly value="1 ea" />
          </div>
        </Card>
        {bom ? (
          <Card title="Items">
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Item</th><th>Component</th><th>Description</th><th className="n">Quantity</th><th>Procurement</th><th className="n">In stock</th></tr>
                </thead>
                <tbody>
                  {bom.lines.map((l, i) => (
                    <tr key={l.componentId}>
                      <td>{String((i + 1) * 10).padStart(4, '0')}</td>
                      <td>{l.componentId}</td>
                      <td>{state.master.materials.find((x) => x.id === l.componentId)?.name}</td>
                      <td className="n">{l.qty} ea</td>
                      <td>{procurementKind(state, l.componentId) === 'production' ? 'In-house' : `Buy, ${leadTimeOf(state, l.componentId)} wk`}</td>
                      <td className="n">{state.inventory[l.componentId]?.onHand ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="wb-hint" style={{ marginTop: 8 }}>
              MRP explodes this list: every bike planned for a week becomes one of each component needed that week, its dependent
              requirement.
            </p>
          </Card>
        ) : (
          m && <Card><p className="wb-empty">{m.id} has no bill of materials. It is bought, not built.</p></Card>
        )}
      </div>
      <Bar>
        <Btn onClick={() => open('home')}>Back</Btn>
      </Bar>
    </>
  );
}

// ---------------------------------------------------------------- Material master

type MrpForm = { mrpType: MrpType; safety: string; rop: string; lot: LotSizing; fixed: string; vendor: string };

function MrpFields({ f, set, state, materialId }: { f: MrpForm; set: (f: MrpForm) => void; state: SimState; materialId?: string }) {
  return (
    <div className="wb-form">
      <Select label="MRP type" value={f.mrpType} onChange={(v) => set({ ...f, mrpType: v as MrpType })} options={MRP_TYPES} />
      <Field label="Safety stock" value={f.safety} onChange={(v) => set({ ...f, safety: v })} inputMode="numeric" />
      <Field label="Reorder point" value={f.rop} onChange={(v) => set({ ...f, rop: v })} inputMode="numeric" hint="Used by MRP type VB" />
      <Select label="Lot size" value={f.lot} onChange={(v) => set({ ...f, lot: v as LotSizing })} options={LOT_SIZES} />
      <Field label="Fixed lot size" value={f.fixed} onChange={(v) => set({ ...f, fixed: v })} inputMode="numeric" hint="Used by lot size FX" />
      <Field
        label="Preferred supplier"
        value={f.vendor}
        onChange={(v) => set({ ...f, vendor: v })}
        placeholder="Blank = cheapest"
        help={{ title: 'Suppliers that sell it', items: () => suppliers(state).filter((s) => !materialId || state.master.vendors.find((v) => v.id === s.key)?.prices[materialId] !== undefined) }}
      />
    </div>
  );
}

/** Turn the MRP form into planning params, or the name of the field that is wrong. */
function mrpParams(f: MrpForm): PlanningParams | string {
  const safety = qtyOrNull(f.safety);
  const rop = qtyOrNull(f.rop);
  const fixed = qtyOrNull(f.fixed);
  if (safety === 'bad') return 'Safety stock';
  if (rop === 'bad') return 'Reorder point';
  if (fixed === 'bad') return 'Fixed lot size';
  return {
    mrpType: f.mrpType,
    safetyStock: safety,
    reorderPoint: rop,
    lotSizing: f.lot,
    fixedLotSize: fixed,
    preferredVendorId: f.vendor.trim() ? f.vendor.trim().toUpperCase() : null,
  };
}

function ViewBoxes({ views, set, locked, raw }: { views: Partial<Record<MaterialView, boolean>>; set: (v: Partial<Record<MaterialView, boolean>>) => void; locked?: Partial<Record<MaterialView, boolean>>; raw: boolean }) {
  return (
    <div className="wb-views" role="group" aria-label="Views">
      {MATERIAL_VIEWS.map((v) => {
        const disabled = (raw && v === 'sales') || !!locked?.[v];
        return (
          <label key={v} className={raw && v === 'sales' ? 'off' : undefined}>
            <input type="checkbox" checked={!!views[v] || !!locked?.[v]} disabled={disabled} onChange={(e) => set({ ...views, [v]: e.target.checked })} />
            {VIEW_LABEL[v]}
          </label>
        );
      })}
    </div>
  );
}

export function MatCreate() {
  const { state, run, say, open } = useWb();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [views, setViews] = useState<Partial<Record<MaterialView, boolean>>>({ purchasing: true, mrp: true, accounting: true });
  const [price, setPrice] = useState('');
  const [mrp, setMrp] = useState<MrpForm>({ mrpType: 'PD', safety: '', rop: '', lot: 'EX', fixed: '', vendor: '' });
  const [bad, setBad] = useState<string[]>([]);

  const save = () => {
    const missing = [!id.trim() && 'Material', !name.trim() && 'Description', views.accounting && !(parseAmount(price)! > 0) && 'Standard price'].filter(Boolean) as string[];
    setBad(missing);
    if (missing.length) return say(`Fill in all required entry fields: ${missing.join(', ')}`, 'err');
    const params = views.mrp ? mrpParams(mrp) : {};
    if (typeof params === 'string') return setBad([params]), say(`${params}: enter a whole number, or leave it blank`, 'err');
    if (views.mrp) delete params.preferredVendorId; // a new material has no supplier yet
    const r = run({ type: 'createMaterial', id: id.trim(), name: name.trim(), materialType: 'raw', views, standardCost: parseAmount(price) ?? undefined, ...params });
    if (!r.state) return say(r.error, 'err');
    const text = lastEvent(r.state);
    say(text, /without/.test(text) ? 'warn' : 'ok');
    open('home');
  };

  return (
    <>
      <AppHeader app="mat-create" />
      <div className="wb-body">
        <Card title="Initial screen">
          <div className="wb-form">
            <Field label="Material" required value={id} onChange={(v) => setId(v.toUpperCase())} bad={bad.includes('Material')} placeholder="e.g. BELL" hint="2 to 18 letters, digits and dashes" />
            <Field label="Description" required value={name} onChange={setName} bad={bad.includes('Description')} />
            <Field label="Material type" readOnly value="ROH  Raw material" />
            <Field label="Industry sector" readOnly value="M  Mechanical engineering" />
            <Field label="Base unit" readOnly value="EA  Each" />
          </div>
        </Card>
        <Card title="Select views">
          <ViewBoxes views={views} set={setViews} raw />
          <p className="wb-hint" style={{ marginTop: 8 }}>
            Each department maintains its own view. Purchasing needs it to order, accounting to value a goods receipt, MRP to plan it.
          </p>
        </Card>
        {views.accounting && (
          <Card title="Accounting 1">
            <div className="wb-form">
              <Field label="Valuation class" readOnly value="3000  Raw materials" />
              <Field label="Price control" readOnly value="S  Standard price" />
              <Field label="Standard price" required value={price} onChange={setPrice} bad={bad.includes('Standard price')} inputMode="decimal" />
            </div>
          </Card>
        )}
        {views.mrp && (
          <Card title="MRP 1 and 2">
            <MrpFields f={mrp} set={setMrp} state={state} />
          </Card>
        )}
        {views.purchasing && (
          <Card title="Purchasing">
            <div className="wb-form">
              <Field label="Purchasing group" readOnly value="R01  Ridgeline buyers" />
              <Field label="Order unit" readOnly value="EA" />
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

export function MatChange() {
  const { state, open, param } = useWb();
  const [mat, setMat] = useState(param ?? '');
  const [loaded, setLoaded] = useState<string | null>(param && findMaterial(state, param) ? param.toUpperCase() : null);
  const m = loaded ? findMaterial(state, loaded) : undefined;
  return (
    <>
      <AppHeader app="mat-change" />
      {m ? (
        <MatChangeForm key={m.id} materialId={m.id} onBack={() => setLoaded(null)} />
      ) : (
        <>
          <div className="wb-body">
            <Card title="Initial screen">
              <div className="wb-form">
                <Field label="Material" required value={mat} onChange={setMat} bad={!!mat.trim() && !findMaterial(state, mat)} placeholder="F4 for value help" help={{ title: 'Select material', items: () => allMaterials(state) }} />
                <Field label="Description" readOnly value={findMaterial(state, mat)?.name ?? ''} />
              </div>
            </Card>
          </div>
          <Bar>
            <Btn onClick={() => open('home')}>Cancel</Btn>
            <Btn primary onClick={() => findMaterial(state, mat) && setLoaded(mat.trim().toUpperCase())}>Continue</Btn>
          </Bar>
        </>
      )}
    </>
  );
}

function MatChangeForm({ materialId, onBack }: { materialId: string; onBack: () => void }) {
  const { state, run, say, open } = useWb();
  const m = state.master.materials.find((x) => x.id === materialId)!;
  const raw = m.type === 'raw';
  const has = Object.fromEntries(MATERIAL_VIEWS.map((v) => [v, hasView(m, v) && !(raw && v === 'sales')])) as Record<MaterialView, boolean>;
  const p = planningOf(m);
  const [name, setName] = useState(m.name);
  const [views, setViews] = useState<Partial<Record<MaterialView, boolean>>>({});
  const [price, setPrice] = useState(String(m.standardCost));
  const [sales, setSales] = useState(m.salesPrice !== undefined ? String(m.salesPrice) : '');
  const [mrp, setMrp] = useState<MrpForm>({
    mrpType: p.mrpType,
    safety: m.safetyStock !== undefined ? String(m.safetyStock) : '',
    rop: m.reorderPoint !== undefined ? String(m.reorderPoint) : '',
    lot: p.lotSizing,
    fixed: m.fixedLotSize !== undefined ? String(m.fixedLotSize) : '',
    vendor: m.preferredVendorId ?? '',
  });
  const now = { ...has, ...views };

  const save = () => {
    const params = now.mrp ? mrpParams(mrp) : {};
    if (typeof params === 'string') return say(`${params}: enter a whole number, or leave it blank`, 'err');
    const cost = parseAmount(price);
    if (now.accounting && !(cost! > 0)) return say('The accounting view needs a standard price above zero', 'err');
    const sp = parseAmount(sales);
    const added = MATERIAL_VIEWS.filter((v) => views[v] && !has[v]);
    const r = run({
      type: 'changeMaterial',
      materialId: m.id,
      name,
      views: added.length ? Object.fromEntries(added.map((v) => [v, true])) : undefined,
      standardCost: cost ?? undefined,
      salesPrice: !raw && sp !== null ? sp : undefined,
      ...params,
    });
    if (!r.state) return say(r.error, 'err');
    say(added.length ? `Material ${m.id} changed: ${added.map((v) => VIEW_LABEL[v].toLowerCase()).join(', ')} view added` : `Material ${m.id} changed`, 'ok');
    open('home');
  };

  return (
    <>
      <div className="wb-body">
        <Card title={`${m.id} ${m.name}`}>
          <div className="wb-form">
            <Field label="Description" value={name} onChange={setName} />
            <Field label="Material type" readOnly value={raw ? 'ROH  Raw material' : 'FERT  Finished product'} />
            <Field label="Created" readOnly value={m.createdWeek ? `Week ${m.createdWeek}` : 'Company master data'} />
          </div>
        </Card>
        <Card title="Views">
          <ViewBoxes views={views} set={setViews} locked={has} raw={raw} />
          {MATERIAL_VIEWS.some((v) => !now[v] && !(raw && v === 'sales')) && (
            <p className="wb-hint" style={{ marginTop: 8 }}>
              Missing views: {MATERIAL_VIEWS.filter((v) => !now[v] && !(raw && v === 'sales')).map((v) => VIEW_LABEL[v]).join(', ')}. Tick one to extend the
              material. A view cannot be removed once it is maintained.
            </p>
          )}
        </Card>
        {now.accounting && (
          <Card title="Accounting 1">
            <div className="wb-form">
              <Field label="Standard price" value={price} onChange={setPrice} inputMode="decimal" hint={money(m.standardCost) + ' today'} />
              {!raw && <Field label="Sales price" value={sales} onChange={setSales} inputMode="decimal" />}
            </div>
          </Card>
        )}
        {now.mrp && (
          <Card title="MRP 1 and 2">
            <MrpFields f={mrp} set={setMrp} state={state} materialId={m.id} />
          </Card>
        )}
      </div>
      <Bar>
        <Btn onClick={onBack}>Other material</Btn>
        <Btn onClick={() => open('mrp-list', m.id)}>MRP list</Btn>
        <Btn primary onClick={save}>Save</Btn>
      </Bar>
    </>
  );
}

// ---------------------------------------------------------------- Business partner (supplier)

type PriceLine = { mat: string; price: string };

export function Bp() {
  const { state, run, say, open, param } = useWb();
  const [mode, setMode] = useState<'create' | 'change'>(param ? 'change' : 'create');
  const [vend, setVend] = useState(param ?? '');
  const v = state.master.vendors.find((x) => x.id === vend.trim().toUpperCase());
  const [name, setName] = useState('');
  const [lead, setLead] = useState('');
  const [terms, setTerms] = useState<PaymentTerms>('NET30');
  const [lines, setLines] = useState<PriceLine[]>([{ mat: '', price: '' }]);
  const [bad, setBad] = useState<string[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Copy the supplier's record into the form when one is picked in change mode.
  if (mode === 'change' && v && loadedFor !== v.id) {
    setLoadedFor(v.id);
    setLead(String(v.leadTimeWeeks));
    setTerms(v.paymentTerms);
    setLines([...Object.entries(v.prices).map(([mat, p]) => ({ mat, price: String(p) })), { mat: '', price: '' }]);
  }

  const switchMode = (m: 'create' | 'change') => {
    setMode(m);
    setLoadedFor(null);
    setBad([]);
    if (m === 'create') {
      setLead('');
      setTerms('NET30');
      setLines([{ mat: '', price: '' }]);
    }
  };

  const prices = (): Record<string, number> | string => {
    const out: Record<string, number> = {};
    for (const l of lines) {
      const mat = l.mat.trim().toUpperCase();
      if (!mat && !l.price.trim()) continue;
      if (!findMaterial(state, mat)) return `Material ${mat || '(blank)'} does not exist`;
      const p = parseAmount(l.price);
      if (!(p! > 0)) return `Enter a net price above zero for ${mat}`;
      out[mat] = p!;
    }
    return out;
  };

  const save = () => {
    const pr = prices();
    if (typeof pr === 'string') return setBad(['Prices']), say(pr, 'err');
    const lt = Number(lead);
    if (mode === 'create') {
      const missing = [!name.trim() && 'Name', !(lt > 0) && 'Planned delivery time'].filter(Boolean) as string[];
      setBad(missing);
      if (missing.length) return say(`Fill in all required entry fields: ${missing.join(', ')}`, 'err');
      const r = run({ type: 'createVendor', name, leadTimeWeeks: lt, paymentTerms: terms, prices: pr });
      if (!r.state) return say(r.error, 'err');
      const text = lastEvent(r.state);
      say(cap(text), /cannot be ordered/.test(text) ? 'warn' : 'ok');
    } else {
      if (!v) return setBad(['Supplier']), say(`Supplier ${vend.trim().toUpperCase() || '(blank)'} does not exist`, 'err');
      const r = run({ type: 'changeVendor', vendorId: v.id, leadTimeWeeks: lt, paymentTerms: terms, prices: pr });
      if (!r.state) return say(r.error, 'err');
      say(`Supplier ${v.id} changed`, 'ok');
    }
    open('home');
  };

  return (
    <>
      <AppHeader app="bp" title={mode === 'create' ? 'Create Business Partner (Supplier)' : 'Change Business Partner (Supplier)'} />
      <div className="wb-body">
        <Card title="Business partner">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <Btn primary={mode === 'create'} onClick={() => switchMode('create')}>Create supplier</Btn>
            <Btn primary={mode === 'change'} onClick={() => switchMode('change')}>Change supplier</Btn>
          </div>
          <div className="wb-form">
            {mode === 'change' ? (
              <>
                <Field label="Supplier" required value={vend} onChange={setVend} bad={bad.includes('Supplier')} placeholder="F4 for value help" help={{ title: 'Select supplier', items: () => suppliers(state) }} />
                <Field label="Name" readOnly value={v?.name ?? ''} />
              </>
            ) : (
              <>
                <Field label="Supplier" readOnly value="Assigned on save" />
                <Field label="Name" required value={name} onChange={setName} bad={bad.includes('Name')} />
              </>
            )}
            <Field label="BP role" readOnly value="FLVN01  Supplier" />
            <Field label="Planned delivery time (weeks)" required value={lead} onChange={setLead} bad={bad.includes('Planned delivery time')} inputMode="numeric" />
            <Select label="Payment terms" value={terms} onChange={(x) => setTerms(x as PaymentTerms)} options={TERMS} />
          </div>
        </Card>
        {(mode === 'create' || v) && (
          <Card title="Purchasing info records (price list)">
            <div className="wb-scroll">
              <table>
                <thead>
                  <tr><th>Material</th><th>Description</th><th className="n">Net price</th></tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td>
                        <input
                          className="wb-cell-input left"
                          aria-label={`Material, line ${i + 1}`}
                          value={l.mat}
                          onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, mat: e.target.value.toUpperCase() } : x)))}
                        />
                      </td>
                      <td>{findMaterial(state, l.mat)?.name ?? ''}</td>
                      <td className="n">
                        <input
                          className="wb-cell-input"
                          aria-label={`Net price, line ${i + 1}`}
                          inputMode="decimal"
                          value={l.price}
                          onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop: 8 }}>
              <Btn onClick={() => setLines([...lines, { mat: '', price: '' }])}>Add line</Btn>
            </div>
            <p className="wb-hint" style={{ marginTop: 8 }}>
              A supplier can only be ordered from for materials it has a price for. Prices are for raw materials, per each.
            </p>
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
