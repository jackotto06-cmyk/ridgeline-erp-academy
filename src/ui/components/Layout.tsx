import { NavLink, Outlet, Link, useMatch } from 'react-router-dom';
import { modules } from '../../content/loader';
import { itemPath, useCurrentModule, useModuleProgress } from '../../progress/unlocks';

const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/modules', label: 'Modules', end: false },
  { to: '/courses', label: 'Courses', end: false },
  { to: '/kpis', label: 'KPIs', end: false },
];

export function Layout() {
  // A Workbench lab uses the whole window, like a real ERP session.
  const lab = useMatch('/course/:courseId/lab/:labId');
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 bg-paper/75 text-ink backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Link to="/" className="group flex items-center gap-2.5" aria-label="Ridgeline ERP Academy, home">
            <Logo />
            <span className="hidden font-display text-xl font-semibold leading-none tracking-tight min-[420px]:inline">Ridgeline</span>
            <span className="hidden rounded-md border border-lime/25 bg-lime/10 px-1.5 py-0.5 font-mono text-xs text-lime sm:inline">
              ERP Academy
            </span>
          </Link>
          <nav className="ml-auto flex gap-1 rounded-full border border-line bg-surface/70 p-1" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `rounded-full px-2.5 py-1.5 text-[15px] font-medium transition-colors sm:px-4 sm:text-base ${isActive ? 'bg-white/10 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]' : 'text-muted hover:text-ink'}`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <ProgressChip />
        </div>
        {/* Hairline with a lime segment under the logo, like a flow line leaving the mark. */}
        <div
          aria-hidden="true"
          className="h-px bg-[linear-gradient(90deg,transparent_0%,rgb(201_242_122/0.55)_12%,rgb(62_207_142/0.35)_35%,rgb(255_255_255/0.09)_60%)]"
        />
      </header>
      <main className={lab ? 'flex w-full flex-1 flex-col' : 'mx-auto w-full max-w-6xl flex-1 px-4 py-8'}>
        <Outlet />
      </main>
      <footer className={`border-t border-line${lab ? ' hidden' : ''}`}>
        <div className="mx-auto max-w-6xl px-4 py-5 text-sm text-muted">
          Ridgeline Bikes is a fictional company. Progress is saved in this browser only.
        </div>
      </footer>
    </div>
  );
}

/** Progress through the playable module, linking to the next step. */
function ProgressChip() {
  const module = useCurrentModule(modules);
  const { doneCount, total, next } = useModuleProgress(module);
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <Link
      to={next ? itemPath(next) : '/modules'}
      className="hidden items-center gap-2 rounded-full border border-line bg-surface/70 py-1 pl-1 pr-3 text-sm text-muted transition-colors hover:text-ink md:flex"
      title={`${module.title}: ${doneCount} of ${total} steps done`}
    >
      <svg viewBox="0 0 20 20" className="h-7 w-7 -rotate-90" aria-hidden="true">
        <circle cx="10" cy="10" r={r} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth="2.5" />
        <circle
          cx="10"
          cy="10"
          r={r}
          fill="none"
          stroke="#c9f27a"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={`${(doneCount / total) * c} ${c}`}
        />
      </svg>
      <span className="font-mono tabular-nums">
        <span className="text-ink">{doneCount}</span>/{total}
      </span>
    </Link>
  );
}

/** Flow R: the letter R drawn as a document flow, PO -> receipt -> invoice. */
function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-8 w-8 transition-transform group-hover:-rotate-3" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#0d1a16" />
      <rect x=".5" y=".5" width="31" height="31" rx="7.5" fill="none" stroke="#3ecf8e" strokeOpacity=".35" />
      <path
        d="M10 25 V7.5 H17.5 A5 5 0 0 1 17.5 17.5 H10 M16 17.5 L22.5 25"
        fill="none"
        stroke="#c9f27a"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="25" r="2.6" fill="#3ecf8e" stroke="#0d1a16" strokeWidth="1.2" />
      <circle cx="10" cy="7.5" r="2.6" fill="#3ecf8e" stroke="#0d1a16" strokeWidth="1.2" />
      <circle cx="22.5" cy="25" r="2.6" fill="#ff7a63" stroke="#0d1a16" strokeWidth="1.2" />
    </svg>
  );
}
