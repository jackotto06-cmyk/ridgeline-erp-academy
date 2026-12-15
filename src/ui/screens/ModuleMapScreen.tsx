import { Link } from 'react-router-dom';
import { activities, lessons, modules } from '../../content/loader';
import type { ModuleDef } from '../../content/schema';
import { itemPath, useModuleProgress } from '../../progress/unlocks';
import { useProgress } from '../../progress/progressStore';
import { Card, PageTitle, ProgressBar } from '../components/ui';
import { StatusIcon } from '../components/DocFlow';

const ACTIVITY_LABEL: Record<string, string> = {
  'process-order': 'Ordering',
  'scenario-decision': 'Decision',
  'exception-hunt': 'Exception hunt',
  'run-the-business': 'Business round',
  'record-audit': 'Record audit',
};

export function ModuleMapScreen() {
  return (
    <div>
      <PageTitle eyebrow="Module map" title="Six modules, one company">
        Each module follows a real ERP process at Ridgeline Bikes. Modules open as they are released;{' '}
        {released()} ready now.
      </PageTitle>
      <ol className="space-y-4">
        {modules.map((m) => (
          <li key={m.id}>
            <ModuleCard module={m} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function ModuleCard({ module: m }: { module: ModuleDef }) {
  const { items, doneCount, total } = useModuleProgress(m);
  const scores = useProgress((s) => s.activities);
  const open = m.status === 'available';
  return (
    <Card className={open ? 'border-pine-200' : 'opacity-80'}>
      <div className="flex flex-wrap items-start gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-display text-lg font-medium ${open ? 'bg-pine-500/15 text-lime border border-pine-500/30' : 'bg-paper text-muted'}`}>
          {m.number}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-medium">{m.title}</h2>
            {!open && <span className="text-sm text-muted">Coming soon</span>}
          </div>
          <p className="mt-1 text-muted">{m.summary}</p>
          <p className="mt-2 text-sm text-muted">{m.topics.join(" · ")}</p>
        </div>
      </div>

      {open && (
        <div className="mt-5">
          <div className="mb-3 flex items-center gap-3 text-sm text-muted">
            <span className="shrink-0">{doneCount} of {total} done</span>
            <ProgressBar value={doneCount / total} label={`${m.title} progress`} />
          </div>
          <ol className="grid gap-2 sm:grid-cols-2">
            {items.map((item, i) => {
              const title = item.kind === 'lesson' ? lessons.get(item.id)?.title : activities.get(item.id)?.title;
              const activity = item.kind === 'activity' ? activities.get(item.id) : undefined;
              const score = scores[item.id];
              const body = (
                <div className={`flex h-full items-center gap-3 rounded-lg border p-3 ${item.unlocked ? 'border-line bg-surface hover:border-pine-500' : 'border-dashed border-line bg-paper'}`}>
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium ${item.done ? 'bg-good text-white' : item.unlocked ? 'bg-lime text-on-lime' : 'bg-line text-muted'}`}>
                    {item.done ? <StatusIcon status="done" className="h-4 w-4" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-muted">
                      {item.kind === 'lesson' ? 'Lesson' : ACTIVITY_LABEL[activity?.type ?? ''] ?? 'Activity'}
                      {!item.unlocked && ' · finish the previous step first'}
                    </div>
                    <div className="font-medium">{title}</div>
                  </div>
                  {score && <span className={`shrink-0 text-sm ${score.passed ? 'text-good' : 'text-muted'}`}>{score.best} pts</span>}
                </div>
              );
              return (
                <li key={item.id}>
                  {item.unlocked ? <Link to={itemPath(item)} className="block h-full rounded-lg">{body}</Link> : body}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Card>
  );
}

/** "Module 2 is" or "Modules 2 and 3 are", from the released modules. */
function released(): string {
  const n = modules.filter((m) => m.status === 'available').map((m) => m.number);
  if (n.length <= 1) return `Module ${n[0] ?? 2} is`;
  return `Modules ${n.slice(0, -1).join(', ')} and ${n[n.length - 1]} are`;
}
