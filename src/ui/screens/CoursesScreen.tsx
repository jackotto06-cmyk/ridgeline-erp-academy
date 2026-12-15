import { Link } from 'react-router-dom';
import { courses } from '../../content/loader';
import type { Course, Track } from '../../content/schema';
import { useCourseProgress } from '../../courses/progress';
import { PageTitle, ProgressBar } from '../components/ui';
import { StatusIcon } from '../components/DocFlow';

export const TRACK_LABEL: Record<Track, string> = {
  procurement: 'Procurement',
  inventory: 'Inventory',
  'order-to-cash': 'Order-to-cash',
  planning: 'Planning',
  production: 'Production',
  'master-data': 'Master data',
};

export function CoursesScreen() {
  const available = courses.filter((c) => c.status === 'available');
  const soon = courses.filter((c) => c.status !== 'available');
  return (
    <div>
      <PageTitle eyebrow="Topic courses" title="One topic, fifteen minutes">
        Short courses you can take in any order, without finishing the modules first. The hands-on ones open the
        Workbench, Ridgeline's own ERP system, so you practice the screens and transaction codes you will meet at work.
      </PageTitle>

      <ul className="grid gap-4 md:grid-cols-2">
        {available.map((c) => (
          <li key={c.id}>
            <CourseCard course={c} />
          </li>
        ))}
      </ul>

      {soon.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-lg font-medium">Coming with the next modules</h2>
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {soon.map((c) => (
              <li key={c.id} className="flex items-baseline gap-3 border-t border-line py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{c.title}</div>
                  <div className="text-sm text-muted">{c.summary}</div>
                </div>
                <span className="shrink-0 text-sm text-muted">{TRACK_LABEL[c.track]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CourseCard({ course: c }: { course: Course }) {
  const { doneCount, total, complete, steps } = useCourseProgress(c);
  const hasLab = steps.some((s) => s.step.type === 'lab');
  return (
    <Link
      to={`/course/${c.id}`}
      className="flex h-full min-w-0 flex-col rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-pine-500/60"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>{TRACK_LABEL[c.track]}</span>
        <span aria-hidden>·</span>
        <span>{c.minutes} min</span>
        {hasLab && <span className="rounded-md border border-lime/25 bg-lime/10 px-1.5 text-lime">Workbench lab</span>}
      </div>
      <h2 className="text-xl font-medium">{c.title}</h2>
      <p className="mt-1 text-muted">{c.summary}</p>
      {c.sapEquivalents.length > 0 && (
        <p className="mt-3 font-mono text-sm text-muted">SAP: {c.sapEquivalents.join(' · ')}</p>
      )}
      <div className="mt-auto flex items-center gap-3 pt-4 text-sm text-muted">
        {complete ? (
          <span className="flex items-center gap-1.5 text-good">
            <StatusIcon status="done" className="h-4 w-4" /> Completed
          </span>
        ) : (
          <>
            <span className="shrink-0">{doneCount} of {total}</span>
            <ProgressBar value={doneCount / total} label={`${c.title} progress`} />
          </>
        )}
      </div>
    </Link>
  );
}
