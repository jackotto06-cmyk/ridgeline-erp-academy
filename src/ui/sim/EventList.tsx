import type { SimEvent } from '../../engine';
import { groupByWeek } from './simulate';
import { docText } from '../components/DocText';

const DOT: Record<SimEvent['kind'], string> = {
  info: 'bg-pine-200',
  good: 'bg-good',
  warning: 'bg-amber',
  bad: 'bg-coral',
};

export function EventList({ events, hideRoutine = false, idPrefix }: { events: SimEvent[]; hideRoutine?: boolean; /** Gives each week heading an id, so links can jump to it. */ idPrefix?: string }) {
  const shown = hideRoutine ? events.filter((e) => e.kind !== 'info' || /late|cancel|short/i.test(e.text)) : events;
  if (!shown.length) return <p className="text-muted">Nothing notable happened</p>;
  return (
    <ol className="space-y-4">
      {groupByWeek(shown).map(([week, list]) => (
        <li key={week}>
          <div id={idPrefix ? `${idPrefix}${week}` : undefined} tabIndex={idPrefix ? -1 : undefined} className="mb-1.5 scroll-mt-32 font-display font-medium">Week {week}</div>
          <ul className="space-y-1.5">
            {list.map((e, i) => (
              <li key={i} className="flex gap-2.5 text-base">
                <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[e.kind]}`} aria-hidden />
                <span>{docText(e.text)}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
