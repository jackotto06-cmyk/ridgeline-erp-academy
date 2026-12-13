import type { SimEvent } from '../../engine';
import { groupByWeek } from './simulate';

const DOT: Record<SimEvent['kind'], string> = {
  info: 'bg-pine-200',
  good: 'bg-good',
  warning: 'bg-amber',
  bad: 'bg-coral',
};

export function EventList({ events, hideRoutine = false }: { events: SimEvent[]; hideRoutine?: boolean }) {
  const shown = hideRoutine ? events.filter((e) => e.kind !== 'info' || /late|cancel|short/i.test(e.text)) : events;
  if (!shown.length) return <p className="text-muted">Nothing notable happened.</p>;
  return (
    <ol className="space-y-4">
      {groupByWeek(shown).map(([week, list]) => (
        <li key={week}>
          <div className="mb-1.5 font-display font-bold">Week {week}</div>
          <ul className="space-y-1.5">
            {list.map((e, i) => (
              <li key={i} className="flex gap-2.5 text-[15px]">
                <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[e.kind]}`} aria-hidden />
                <span>{e.text}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
