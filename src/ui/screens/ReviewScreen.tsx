import { useState } from 'react';
import { Link } from 'react-router-dom';
import { lessonChecks, reviewGroupOf } from '../../content/loader';
import { useProgress } from '../../progress/progressStore';
import { INTERVAL_DAYS, nextDueAt, pickDue } from '../../progress/review';
import { CheckQuestion } from '../components/CheckQuestion';
import { ButtonLink, PageTitle } from '../components/ui';
import { untilText } from '../components/format';

const exists = (id: string) => lessonChecks.has(id);

/** The stand-up: a few due questions from earlier lessons, mixed across modules. */
export function ReviewScreen() {
  // Pick once, so answering a question does not reshuffle the list.
  const [ids] = useState(() => pickDue(useProgress.getState().review, Date.now(), reviewGroupOf));
  const [results, setResults] = useState<Record<string, boolean>>({});
  const recordReview = useProgress((s) => s.recordReview);
  const queue = useProgress((s) => s.review);

  if (!ids.length) {
    const next = nextDueAt(queue, exists);
    return (
      <div className="mx-auto max-w-3xl">
        <PageTitle eyebrow="Spaced review" title="Nothing to review right now">
          {next
            ? `Your next stand-up is ready ${untilText(next, Date.now())}.`
            : 'Finish a lesson quick check and its questions will come back here over the next few weeks.'}
        </PageTitle>
        <ButtonLink to="/">Back home</ButtonLink>
      </div>
    );
  }

  const answered = Object.keys(results).length;
  const right = Object.values(results).filter(Boolean).length;

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle eyebrow="Spaced review" title="Morning stand-up">
        Your manager has {ids.length} quick {ids.length === 1 ? 'question' : 'questions'} from lessons you finished
        earlier. Answering from memory is what makes it stick.
      </PageTitle>
      <ol className="space-y-4">
        {ids.map((id, i) => {
          const { check, lesson, module } = lessonChecks.get(id)!;
          return (
            <li key={id}>
              <div className="mb-1.5 text-sm text-muted">
                {module ? `Module ${module.number} · ` : ''}
                {lesson.title}
              </div>
              <CheckQuestion
                check={check}
                number={i + 1}
                onAnswer={(correct) => {
                  setResults((r) => ({ ...r, [id]: correct }));
                  recordReview(id, correct, 'review');
                }}
                footer={(correct) =>
                  correct ? null : (
                    <Link to={`/lesson/${lesson.id}?screen=${check.screen + 1}`} className="mt-2 inline-block text-pine-700 underline-offset-2 hover:underline">
                      Review screen {check.screen + 1}: {lesson.screens[check.screen].title}
                    </Link>
                  )
                }
              />
            </li>
          );
        })}
      </ol>
      {answered === ids.length && (
        <div className="mt-5 flex flex-wrap items-center gap-3" role="status">
          <span className="font-display text-2xl">
            {right} <span className="text-base text-muted">/ {ids.length} right</span>
          </span>
          <p className="min-w-0 flex-1 text-base text-muted">
            Right answers come back after a longer gap, up to {INTERVAL_DAYS[INTERVAL_DAYS.length - 1]} days. Misses come
            back tomorrow.
          </p>
          <ButtonLink to="/">Back home</ButtonLink>
        </div>
      )}
    </div>
  );
}
