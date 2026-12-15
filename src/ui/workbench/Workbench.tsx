import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { advanceWeek, applyAction, type Action, type SimState } from '../../engine';
import { docNo } from '../../courses/docNo';
import { APPS, findApp, type AppId } from './apps';
import { WbContext, useWb, type Msg, type MsgKind, type WbApi } from './context';
import { PoCreate, PoList, PrCreate, PrRelease } from './purchasing';
import { GrPost, Stock, StockMove } from './inventory';
import { ArList, BillCreate, Claims, DlvCreate, DlvGi, SoCreate, SoList } from './sales';
import { DocFlowApp, InvBlocked, InvPost, PayRun } from './payables';
import { Bp, BomDisplay, MatChange, MatCreate, MrpList, MrpRunApp } from './planning';
import { CapacityApp, ProdCreate, ProdList } from './production';
import './workbench.css';

export const SCREENS: Record<AppId, () => React.JSX.Element> = {
  'pr-create': PrCreate,
  'pr-release': PrRelease,
  'po-create': PoCreate,
  'po-list': PoList,
  'gr-post': GrPost,
  stock: Stock,
  'stock-move': StockMove,
  'inv-post': InvPost,
  'inv-blocked': InvBlocked,
  'pay-run': PayRun,
  'doc-flow': DocFlowApp,
  'so-create': SoCreate,
  'so-list': SoList,
  'dlv-create': DlvCreate,
  'dlv-gi': DlvGi,
  claims: Claims,
  'bill-create': BillCreate,
  ar: ArList,
  'mrp-run': MrpRunApp,
  'mrp-list': MrpList,
  bom: BomDisplay,
  'prod-create': ProdCreate,
  'prod-list': ProdList,
  capacity: CapacityApp,
  'mat-create': MatCreate,
  'mat-change': MatChange,
  bp: Bp,
};

/** Engine messages use short ids (PO-4501); show them as document numbers. */
export const withDocNos = (text: string) =>
  text.replace(/\b(?:PR|PO|SHP|GR|INV|SO|DLV|BIL|CLM|MVT|PLO|PRD)-\d+\b/g, (id) => (id.startsWith('PO-') ? `PO ${docNo(id)}` : docNo(id))).replace(/\bPO PO /g, 'PO ');

type Props = {
  state: SimState;
  onChange: (state: SimState) => void;
  /** Called whenever an app is opened, so labs can check "open the document flow" tasks. */
  onOpenApp?: (app: AppId) => void;
};

export function Workbench({ state, onChange, onOpenApp }: Props) {
  const [view, setView] = useState<{ app: AppId | 'home'; param?: string; n: number }>({ app: 'home', n: 0 });
  const [msg, setMsg] = useState<Msg>({ text: 'Ready', kind: 'info' });
  const [cmd, setCmd] = useState('');
  // Several actions can run in one click (a payment run); each must see the last one's result.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  const say = useCallback((text: string, kind: MsgKind = 'info') => setMsg({ text: withDocNos(text), kind }), []);
  const open = useCallback(
    (app: AppId | 'home', param?: string) => {
      setView((v) => ({ app, param, n: v.n + 1 }));
      if (app !== 'home') onOpenApp?.(app);
    },
    [onOpenApp],
  );
  const run = useCallback<WbApi['run']>(
    (action: Action) => {
      const r = applyAction(latest.current, action);
      if (r.error) return { error: withDocNos(r.error) };
      latest.current = r.state;
      onChange(r.state);
      return { state: r.state };
    },
    [onChange],
  );

  const nextWeek = () => {
    const r = advanceWeek(latest.current);
    latest.current = r.state;
    onChange(r.state);
    // Events dated the new week: deliveries, invoices, corrections.
    const news = r.events.filter((e) => e.week === r.state.week);
    say(
      news.length ? `Week ${r.state.week}: ${news.map((e) => e.text).join(' ')}` : `Week ${r.state.week} started. Nothing new arrived.`,
      news.some((e) => e.kind === 'bad') ? 'warn' : 'info',
    );
  };

  const submitCmd = (e: FormEvent) => {
    e.preventDefault();
    const app = findApp(cmd);
    const typed = cmd.trim().toUpperCase();
    setCmd('');
    if (!typed) return;
    if (/^\/N$/.test(typed)) return open('home');
    if (!app) return say(`Transaction ${typed.replace(/^\/N/, '')} does not exist`, 'err');
    open(app.id);
  };

  const api = useMemo<WbApi>(() => ({ state, run, say, open, param: view.param }), [state, run, say, open, view.param]);
  const Screen = view.app === 'home' ? Launchpad : SCREENS[view.app];

  return (
    <WbContext.Provider value={api}>
      <div className="wb h-full">
        <header className="wb-shell">
          <button type="button" className="wb-brand" onClick={() => open('home')} aria-label="Workbench home">
            <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="8" fill="#c9f27a" />
              <path d="M10 25V7.5h7.5a5 5 0 0 1 0 10H10m6 0 6.5 7.5" fill="none" stroke="#0f2a24" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Workbench <small className="hidden sm:inline">Client 100 · Plant RB01</small>
          </button>
          <form className="wb-cmd" onSubmit={submitCmd} role="search">
            <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="Code, e.g. ME21N" aria-label="Transaction code" autoComplete="off" spellCheck={false} />
          </form>
          <div className="wb-week">
            <span>Week {state.week}</span>
            <button type="button" onClick={nextWeek} title="Let a week pass: deliveries arrive, suppliers send invoices, customers sign for orders and pay">Next week</button>
          </div>
        </header>
        <main className="wb-main">
          <Screen key={view.n} />
        </main>
        <div className={`wb-status ${msg.kind === 'info' ? '' : msg.kind}`} role="status" aria-live="polite">
          <span className="dot" aria-hidden />
          <span>{msg.text}</span>
        </div>
      </div>
    </WbContext.Provider>
  );
}

function Launchpad() {
  const { state, open } = useWb();
  const groups = [...new Set(APPS.map((a) => a.group))];
  return (
    <>
      <div className="wb-hdr">
        <div className="wb-crumb">Ridgeline Bikes · Week {state.week}</div>
        <h1 className="wb-title">My Home</h1>
      </div>
      <div className="wb-body">
        {groups.map((g) => (
          <section key={g}>
            <h2 className="wb-group">{g}</h2>
            <div className="wb-tiles">
              {APPS.filter((a) => a.group === g).map((a) => {
                const n = a.count?.(state);
                return (
                  <button key={a.id} type="button" className="wb-tile" onClick={() => open(a.id)}>
                    <b>{a.title}</b>
                    <span>{a.subtitle}</span>
                    {n !== undefined && <div className={`num${a.alert && n > 0 ? ' red' : ''}`}>{n}</div>}
                    <div className="ft"><span className="wb-tc">{a.code}</span></div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
