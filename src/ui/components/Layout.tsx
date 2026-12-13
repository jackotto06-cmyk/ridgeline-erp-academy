import { NavLink, Outlet, Link } from 'react-router-dom';

const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/modules', label: 'Modules', end: false },
  { to: '/kpis', label: 'KPIs', end: false },
];

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/80 text-ink backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-medium">
            <Logo />
            Ridgeline <span className="hidden font-normal text-lime/80 sm:inline">ERP Academy</span>
          </Link>
          <nav className="ml-auto flex gap-1 rounded-full border border-line bg-surface/70 p-1" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `rounded-full px-3 py-1.5 text-base font-medium transition-colors sm:px-4 ${isActive ? 'bg-white/10 text-ink' : 'text-muted hover:text-ink'}`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-5 text-sm text-muted">
          Ridgeline Bikes is a fictional company. Progress is saved in this browser only.
        </div>
      </footer>
    </div>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#e6f5c8" />
      <circle cx="10" cy="20" r="5" fill="none" stroke="#00463c" strokeWidth="2.5" />
      <circle cx="23" cy="20" r="5" fill="none" stroke="#00463c" strokeWidth="2.5" />
      <path d="M10 20 L15 11 H21 L23 20 M15 11 L17 20" fill="none" stroke="#ff6f59" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
