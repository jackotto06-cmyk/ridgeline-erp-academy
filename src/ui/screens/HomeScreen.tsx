import { company, getModule, lessons, activities } from '../../content/loader';
import { itemPath, useModuleProgress } from '../../progress/unlocks';
import { useProgress } from '../../progress/progressStore';
import { ButtonLink, Card, KpiTile, ProgressBar } from '../components/ui';
import { pct } from '../components/format';

const LOOP = [
  { name: 'Lesson', text: 'A short, plain-language explanation of one ERP concept with real-world examples.' },
  { name: 'Activity', text: 'Apply it inside Ridgeline: make a call, order the steps, or catch the bad invoice.' },
  { name: 'Consequence', text: 'The simulation runs forward and shows what your decisions caused.' },
];

export function HomeScreen() {
  const p2p = getModule('procure-to-pay')!;
  const { doneCount, total, next } = useModuleProgress(p2p);
  const lastRun = useProgress((s) => s.runs[0]);
  const nextTitle = next ? (next.kind === 'lesson' ? lessons.get(next.id)?.title : activities.get(next.id)?.title) : null;

  return (
    <div className="space-y-10">
      <section className="overflow-hidden rounded-2xl bg-pine-800 text-white">
        <div className="grid gap-8 p-6 sm:p-10 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-center">
          <div>
            <p className="mb-3 text-lime">You just joined {company.name}</p>
            <h1 className="text-4xl font-medium leading-[1.05] sm:text-5xl">Learn ERP by running a company</h1>
            <p className="mt-4 max-w-xl text-white/85">
              {company.tagline} Buy the parts, keep customers happy, pay vendors the right way, and watch every decision
              show up in your KPIs.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              {next ? (
                <ButtonLink to={itemPath(next)} className="!bg-lime !text-pine-800 hover:!bg-white">
                  {doneCount ? `Continue: ${nextTitle}` : 'Start the first lesson'}
                </ButtonLink>
              ) : (
                <ButtonLink to="/kpis" className="!bg-lime !text-pine-800">See your KPIs</ButtonLink>
              )}
              <ButtonLink to="/modules" variant="ghost" className="!text-white hover:!bg-white/10">All modules</ButtonLink>
            </div>
          </div>
          <FactoryFlow />
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-lg font-medium">How each module works</h2>
        <ol className="grid gap-6 md:grid-cols-3 md:gap-8">
          {LOOP.map((s, i) => (
            <li key={s.name} className="border-t border-line pt-4">
              <div className="mb-1 flex items-baseline gap-2">
                <span className="font-mono text-sm text-muted">0{i + 1}</span>
                <h3 className="font-medium">{s.name}</h3>
              </div>
              <p className="text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <h2 className="text-xl font-medium">Module 2: Procure-to-pay</h2>
          <p className="mt-1 text-muted">{doneCount} of {total} steps done</p>
          <div className="mt-3"><ProgressBar value={doneCount / total} label="Module 2 progress" /></div>
        </Card>
        <Card>
          <h2 className="text-xl font-medium">Your last business round</h2>
          {lastRun ? (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <KpiTile label="OTIF" value={pct(lastRun.summary.otif)} />
              <KpiTile label="Score" value={`${lastRun.points}`} />
              <KpiTile label="Lost orders" value={`${lastRun.summary.lostOrders}`} />
            </div>
          ) : (
            <p className="mt-1 text-muted">Finish the six-week purchasing round to see your KPIs here</p>
          )}
        </Card>
      </section>
    </div>
  );
}

/** The procure-to-pay flow drawn as the hero picture. */
function FactoryFlow() {
  const steps = ['Requisition', 'Purchase order', 'Goods receipt', 'Invoice', '3-way match', 'Payment'];
  return (
    <svg viewBox="0 0 360 300" className="h-auto w-full" role="img" aria-label="Procure-to-pay flow from requisition to payment">
      <rect x="0" y="0" width="360" height="300" rx="16" fill="#00574a" />
      {steps.map((s, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = 24 + col * 168;
        const y = 24 + row * 92;
        const last = i === steps.length - 1;
        return (
          <g key={s}>
            <rect x={x} y={y} width="144" height="60" rx="10" fill={last ? '#e6f5c8' : '#00463c'} stroke="#a9d6c9" strokeWidth="1.25" />
            <text x={x + 14} y={y + 24} fontSize="12" fill={last ? '#00463c' : '#a9d6c9'}>Step {i + 1}</text>
            <text x={x + 14} y={y + 44} fontSize="15" fontWeight="500" fill={last ? '#00463c' : '#ffffff'}>{s}</text>
          </g>
        );
      })}
      <g stroke="#ff6f59" strokeWidth="2.5" fill="none" strokeLinecap="round">
        <path d="M168 54 H192" />
        <path d="M264 84 V100 H96 V116" />
        <path d="M168 146 H192" />
        <path d="M264 176 V192 H96 V208" />
        <path d="M168 238 H192" />
      </g>
    </svg>
  );
}
