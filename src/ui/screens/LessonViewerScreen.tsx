import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getCourse, lessons, moduleOf } from '../../content/loader';
import { useProgress } from '../../progress/progressStore';
import { itemPath, nextItemAfter } from '../../progress/unlocks';
import { Badge, Button, Card } from '../components/ui';
import { Md } from '../components/Md';
import { DocFlow } from '../components/DocFlow';
import { CheckQuestion, answerText } from '../components/CheckQuestion';
import { NotFoundScreen } from './NotFoundScreen';

type Phase = 'predict' | 'screens' | 'check';
type Answer = { correct: boolean; picked: string };

const CALLOUT = {
  'real-world': { label: 'In the real world', cls: 'border-pine-200 bg-pine-50' },
  tip: { label: 'Tip', cls: 'border-pine-200 bg-lime/10' },
  'watch-out': { label: 'Watch out', cls: 'border-coral/30 bg-coral-50' },
} as const;

export function LessonViewerScreen() {
  const { lessonId = '' } = useParams();
  const lesson = lessons.get(lessonId);
  const [params] = useSearchParams();
  // ?screen=N (1-based) opens a specific screen, e.g. from a debrief tip.
  const deepLink = Number(params.get('screen')) - 1;
  const [index, setIndex] = useState(() => (lesson && deepLink > 0 && deepLink < lesson.screens.length ? deepLink : 0));
  // A deep link to a screen (from a debrief or a review) skips the predict question.
  const [phase, setPhase] = useState<Phase>(() => (lesson?.predict && !(deepLink > 0) ? 'predict' : 'screens'));
  const [prediction, setPrediction] = useState<Answer | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const navigate = useNavigate();
  const completeLesson = useProgress((s) => s.completeLesson);
  const recordReview = useProgress((s) => s.recordReview);
  if (!lesson) return <NotFoundScreen />;

  const module = moduleOf(lesson.id);
  const screen = lesson.screens[index];
  const last = index === lesson.screens.length - 1;
  // Opened from a topic course: go back to the course instead of the module's next step.
  const course = getCourse(params.get('course') ?? '');
  const next = course ? null : nextItemAfter(module, lesson.id);

  const checks = lesson.checks;
  const allAnswered = checks.every((c) => answers[c.id]);
  const goToScreen = (i: number) => {
    setPhase('screens');
    setIndex(i);
    window.scrollTo({ top: 0 });
  };

  const finish = () => {
    completeLesson(lesson.id);
    navigate(course ? `/course/${course.id}` : next ? itemPath(next) : '/modules');
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>{course ? `Course · ${course.title}` : module ? `Module ${module.number} · ${module.title}` : 'Lesson'}</span>
        <span aria-hidden>·</span>
        <span>About {lesson.minutes} min</span>
      </div>
      <h1 className="text-3xl font-medium leading-tight sm:text-4xl">{lesson.title}</h1>
      <p className="mt-2 text-muted">{lesson.summary}</p>

      <div className="mt-6 flex gap-1.5" aria-label={`Screen ${index + 1} of ${lesson.screens.length}`}>
        {lesson.screens.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Go to screen ${i + 1}`}
            onClick={() => goToScreen(i)}
            className={`h-2 flex-1 rounded-full ${phase === 'check' || (phase === 'screens' && i <= index) ? 'bg-pine-500' : 'bg-pine-100'}`}
          />
        ))}
        {checks.length > 0 && (
          <span
            aria-hidden
            title="Quick check"
            className={`h-2 w-10 rounded-full border border-lime/40 ${phase === 'check' ? 'bg-lime' : 'bg-transparent'}`}
          />
        )}
      </div>

      {phase === 'predict' && lesson.predict && (
        <section className="mt-4" aria-labelledby="predict-title">
          <div className="mb-3">
            <h2 id="predict-title" className="text-2xl font-medium">Predict first</h2>
            <p className="mt-1 text-muted">Take a guess before the lesson. There is no score; the lesson answers it.</p>
          </div>
          <CheckQuestion
            check={lesson.predict}
            predict
            initial={prediction?.picked}
            onAnswer={(correct, picked) => setPrediction({ correct, picked })}
            footer={() => <p>Locked in. Screen {lesson.predict!.screen + 1} answers it, and you will see how you did at the end.</p>}
          />
          <div className="mt-5 flex justify-end">
            <Button onClick={() => setPhase('screens')}>{prediction ? 'Start the lesson' : 'Skip and start'}</Button>
          </div>
        </section>
      )}

      {phase === 'check' && (
        <section className="mt-4" aria-labelledby="check-title">
          <div className="mb-3">
            <h2 id="check-title" className="text-2xl font-medium">Quick check</h2>
            <p className="mt-1 text-muted">
              {checks.length} {checks.length === 1 ? 'question' : 'questions'} from memory. These come back in your
              stand-up review over the next few weeks.
            </p>
          </div>
          {lesson.predict && prediction && (
            <div className="mb-4 rounded-xl border border-line bg-paper p-4 text-base">
              <div className="mb-1 text-sm font-medium text-muted">Your prediction</div>
              <p className="font-medium">{lesson.predict.prompt}</p>
              <p className="mt-1">
                You guessed <span className="text-ink">{lesson.predict.options[Number(prediction.picked)]}</span>.{' '}
                {prediction.correct ? (
                  <span className="text-good">You called it.</span>
                ) : (
                  <span className="text-[#ff8a75]">The answer is {answerText(lesson.predict)}.</span>
                )}
              </p>
              <Md text={lesson.predict.explain} className="mt-1 text-ink/85" />
            </div>
          )}
          <ol className="space-y-4">
            {checks.map((c, i) => (
              <li key={c.id}>
                <CheckQuestion
                  check={c}
                  number={i + 1}
                  initial={answers[c.id]?.picked}
                  onAnswer={(correct, picked) => {
                    setAnswers((a) => ({ ...a, [c.id]: { correct, picked } }));
                    recordReview(c.id, correct, 'lesson');
                  }}
                  footer={(correct) =>
                    correct ? null : (
                      <button type="button" onClick={() => goToScreen(c.screen)} className="mt-2 text-pine-700 underline-offset-2 hover:underline">
                        Review screen {c.screen + 1}: {lesson.screens[c.screen].title}
                      </button>
                    )
                  }
                />
              </li>
            ))}
          </ol>
        </section>
      )}

      {phase === 'screens' && (
      <Card className="mt-4">
        <div className="mb-1 text-sm text-muted">Screen {index + 1} of {lesson.screens.length}</div>
        <h2 className="mb-4 text-2xl font-medium">{screen.title}</h2>
        <Md text={screen.body} />
        {screen.diagram && (
          <figure className="mt-5 rounded-xl bg-paper p-3 sm:p-4">
            <DocFlow steps={screen.diagram.steps} highlight={screen.diagram.highlight} label="Document flow diagram" />
            {screen.diagram.caption && <figcaption className="mt-3 text-base text-muted">{screen.diagram.caption}</figcaption>}
          </figure>
        )}
        {screen.callout && (
          <div className={`mt-5 rounded-lg border p-4 ${CALLOUT[screen.callout.kind].cls}`}>
            <div className="mb-1 text-sm font-medium">{CALLOUT[screen.callout.kind].label}</div>
            <p>{screen.callout.text}</p>
          </div>
        )}
        {last && lesson.keyTerms.length > 0 && (
          <div className="mt-6 border-t border-line pt-5">
            <h3 className="mb-3 text-lg font-medium">Key terms</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              {lesson.keyTerms.map((t) => (
                <div key={t.term} className="rounded-lg bg-paper p-3">
                  <dt className="font-medium">{t.term}</dt>
                  <dd className="text-base text-muted">{t.definition}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Card>
      )}

      {phase !== 'predict' && (
        <div className="mt-5 flex items-center justify-between gap-3">
          {phase === 'check' ? (
            <Button variant="secondary" onClick={() => goToScreen(lesson.screens.length - 1)}>Back</Button>
          ) : (
            <Button
              variant="secondary"
              disabled={index === 0 && !lesson.predict}
              onClick={() => (index === 0 ? setPhase('predict') : setIndex((i) => i - 1))}
            >
              Back
            </Button>
          )}
          {phase === 'screens' && !last ? (
            <Button onClick={() => setIndex((i) => i + 1)}>Next</Button>
          ) : phase === 'screens' && checks.length > 0 ? (
            <Button onClick={() => { setPhase('check'); window.scrollTo({ top: 0 }); }}>Quick check</Button>
          ) : (
            <Button onClick={finish} disabled={phase === 'check' && !allAnswered}>
              {course ? 'Done, back to course' : next ? 'Done, continue' : 'Done'}
            </Button>
          )}
        </div>
      )}
      {useProgress.getState().completedLessons.includes(lesson.id) && (
        <div className="mt-3"><Badge tone="good">Completed</Badge></div>
      )}
    </div>
  );
}
