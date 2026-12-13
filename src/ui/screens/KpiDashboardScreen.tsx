import { useState } from 'react';
import { activities } from '../../content/loader';
import { useProgress } from '../../progress/progressStore';
import { Button, ButtonLink, Card, KpiTile, PageTitle } from '../components/ui';
import { money, pct } from '../components/format';
import { MoneyLine, OtifBars } from '../components/WeeklyChart';

const KPI_HELP = [
  { name: 'OTIF', text: 'Share of customer orders shipped on time and in full. The number your customers judge you by.' },
  { name: 'Total cost', text: 'Cost of the bikes you shipped plus overhead, holding cost, rush fees, late fees and overpayments.' },
  { name: 'Inventory turns', text: 'How many times a year your stock would sell through at this pace. Higher means less cash tied up on shelves.' },
  { name: 'Cash', text: 'Money in the bank. Paying vendors early or buying too much stock drains it.' },
];

const HABITS = [
  { key: 'posWithoutRequisition', label: 'POs without a requisition', bad: true },
  { key: 'invoicesPaidUnmatched', label: 'Invoices paid unmatched', bad: true },
  { key: 'invoicesPastDue', label: 'Invoices past due', bad: true },
  { key: 'discountsTaken', label: 'Discounts taken', bad: false },
] as const;

export function KpiDashboardScreen() {
  const runs = useProgress((s) => s.runs);
  const records = useProgress((s) => s.activities);
  const resetProgress = useProgress((s) => s.resetProgress);
  const last = runs[0];

  return (
    <div className="space-y-8">
      <PageTitle eyebrow="KPI dashboard" title={last ? `Your last round: ${pct(last.summary.otif)} OTIF, ${last.points} points` : 'Your KPIs show up here'}>
        {last
          ? `Six weeks as Ridgeline's buyer, finished ${new Date(last.finishedAt).toLocaleDateString()}.`
          : 'Play the six-week purchasing round in Module 2 to see your service, cost, inventory and cash results.'}
      </PageTitle>

      {last ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <KpiTile label="OTIF" value={pct(last.summary.otif)} tone={(last.summary.otif ?? 1) >= 0.9 ? 'good' : 'bad'} note={`Fill rate ${pct(last.summary.fillRate)}`} />
            <KpiTile label="Total cost" value={money(last.summary.totalCost)} note={`Revenue ${money(last.summary.revenue)}`} />
            <KpiTile label="Inventory turns" value={last.summary.avgInventoryTurns.toFixed(1)} note={`Avg inventory ${money(last.summary.avgInventoryValue)}`} />
            <KpiTile label="Ending cash" value={money(last.summary.endingCash)} note={`Lowest ${money(last.summary.lowestCash)}`} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 text-lg font-medium">OTIF by week</h2>
              <OtifBars history={last.kpiHistory} />
            </Card>
            <Card>
              <h2 className="mb-3 text-lg font-medium">Cash by week</h2>
              <MoneyLine history={last.kpiHistory} pick={(k) => k.cash} label="Cash by week" />
            </Card>
          </div>
          <Card>
            <h2 className="mb-3 text-lg font-medium">Process habits</h2>
            <dl className="grid grid-cols-2 gap-y-4 md:grid-cols-4 md:divide-x md:divide-line">
              {HABITS.map((h) => {
                const n = last.audit[h.key];
                return (
                  <div key={h.key} className="md:px-5 md:first:pl-0">
                    <dt className="text-sm text-muted">{h.label}</dt>
                    <dd className={`font-display text-2xl font-medium ${h.bad && n ? 'text-[#c2412d]' : 'text-ink'}`}>{n}</dd>
                  </div>
                );
              })}
            </dl>
          </Card>
        </>
      ) : (
        <ButtonLink to="/activity/p2p-run-purchasing">Go to the purchasing round</ButtonLink>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-lg font-medium">Activity scores</h2>
          <ul className="divide-y divide-line">
            {[...activities.values()].map((a) => {
              const r = records[a.id];
              return (
                <li key={a.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{a.title}</div>
                    <div className="text-sm text-muted">{r ? `${r.attempts} attempt${r.attempts === 1 ? '' : 's'}, last ${r.last}` : 'Not played yet'}</div>
                  </div>
                  {r && <span className={`shrink-0 text-sm ${r.passed ? 'text-good' : 'text-muted'}`}>Best {r.best}</span>}
                </li>
              );
            })}
          </ul>
          {runs.length > 1 && (
            <>
              <h3 className="mb-2 mt-5 font-medium">Earlier rounds</h3>
              <ul className="space-y-1 text-base">
                {runs.slice(1).map((r) => (
                  <li key={r.finishedAt}>{new Date(r.finishedAt).toLocaleDateString()}: {r.points} points, OTIF {pct(r.summary.otif)}</li>
                ))}
              </ul>
            </>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-medium">What the KPIs mean</h2>
          <dl className="space-y-3">
            {KPI_HELP.map((k) => (
              <div key={k.name}>
                <dt className="font-medium">{k.name}</dt>
                <dd className="text-muted">{k.text}</dd>
              </div>
            ))}
          </dl>
          <ResetButton onReset={resetProgress} />
        </Card>
      </div>
    </div>
  );
}


function ResetButton({ onReset }: { onReset: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <div className="mt-6 flex flex-wrap items-center gap-2 rounded-lg bg-coral-50 p-3 text-base">
      <span>Erase all progress in this browser?</span>
      <Button variant="danger" onClick={() => { onReset(); setConfirm(false); }}>Erase</Button>
      <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
    </div>
  ) : (
    <Button variant="ghost" className="mt-6" onClick={() => setConfirm(true)}>Reset my progress</Button>
  );
}
