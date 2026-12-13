import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { lessons, moduleOf } from '../../content/loader';
import { useProgress } from '../../progress/progressStore';
import { itemPath, nextItemAfter } from '../../progress/unlocks';
import { Badge, Button, Card } from '../components/ui';
import { Md } from '../components/Md';
import { DocFlow } from '../components/DocFlow';
import { NotFoundScreen } from './NotFoundScreen';

const CALLOUT = {
  'real-world': { label: 'In the real world', cls: 'border-pine-200 bg-pine-50' },
  tip: { label: 'Tip', cls: 'border-pine-200 bg-lime/60' },
  'watch-out': { label: 'Watch out', cls: 'border-coral/30 bg-coral-50' },
} as const;

export function LessonViewerScreen() {
  const { lessonId = '' } = useParams();
  const lesson = lessons.get(lessonId);
  const [params] = useSearchParams();
  // ?screen=N (1-based) opens a specific screen, e.g. from a debrief tip.
  const [index, setIndex] = useState(() => {
    const n = Number(params.get('screen')) - 1;
    return lesson && n > 0 && n < lesson.screens.length ? n : 0;
  });
  const navigate = useNavigate();
  const completeLesson = useProgress((s) => s.completeLesson);
  if (!lesson) return <NotFoundScreen />;

  const module = moduleOf(lesson.id);
  const screen = lesson.screens[index];
  const last = index === lesson.screens.length - 1;
  const next = nextItemAfter(module, lesson.id);

  const finish = () => {
    completeLesson(lesson.id);
    navigate(next ? itemPath(next) : '/modules');
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <span>Module {module?.number} · {module?.title}</span>
        <span aria-hidden>·</span>
        <span>About {lesson.minutes} min</span>
      </div>
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">{lesson.title}</h1>
      <p className="mt-2 text-muted">{lesson.summary}</p>

      <div className="mt-6 flex gap-1.5" aria-label={`Screen ${index + 1} of ${lesson.screens.length}`}>
        {lesson.screens.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Go to screen ${i + 1}`}
            onClick={() => setIndex(i)}
            className={`h-2 flex-1 rounded-full ${i <= index ? 'bg-pine-500' : 'bg-pine-100'}`}
          />
        ))}
      </div>

      <Card className="mt-4">
        <div className="mb-1 text-[13px] text-muted">Screen {index + 1} of {lesson.screens.length}</div>
        <h2 className="mb-4 text-2xl font-bold">{screen.title}</h2>
        <Md text={screen.body} />
        {screen.diagram && (
          <figure className="mt-5 rounded-xl bg-paper p-3 sm:p-4">
            <DocFlow steps={screen.diagram.steps} highlight={screen.diagram.highlight} label="Document flow diagram" />
            {screen.diagram.caption && <figcaption className="mt-3 text-[15px] text-muted">{screen.diagram.caption}</figcaption>}
          </figure>
        )}
        {screen.callout && (
          <div className={`mt-5 rounded-lg border p-4 ${CALLOUT[screen.callout.kind].cls}`}>
            <div className="mb-1 text-[13px] font-semibold">{CALLOUT[screen.callout.kind].label}</div>
            <p>{screen.callout.text}</p>
          </div>
        )}
        {last && lesson.keyTerms.length > 0 && (
          <div className="mt-6 border-t border-line pt-5">
            <h3 className="mb-3 text-lg font-bold">Key terms</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              {lesson.keyTerms.map((t) => (
                <div key={t.term} className="rounded-lg bg-paper p-3">
                  <dt className="font-semibold">{t.term}</dt>
                  <dd className="text-[15px] text-muted">{t.definition}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Card>

      <div className="mt-5 flex items-center justify-between gap-3">
        <Button variant="secondary" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>Back</Button>
        {last ? (
          <Button onClick={finish}>{next ? 'Done, continue' : 'Done'}</Button>
        ) : (
          <Button onClick={() => setIndex((i) => i + 1)}>Next</Button>
        )}
      </div>
      {useProgress.getState().completedLessons.includes(lesson.id) && (
        <div className="mt-3"><Badge tone="good">Completed</Badge></div>
      )}
    </div>
  );
}
