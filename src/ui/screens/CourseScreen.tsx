import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCourse } from '../../content/loader';
import { checkKey, useCourseProgress } from '../../courses/progress';
import { useProgress } from '../../progress/progressStore';
import { Badge, Button, ButtonLink, Card } from '../components/ui';
import { StatusIcon } from '../components/DocFlow';
import { TRACK_LABEL } from './CoursesScreen';
import { NotFoundScreen } from './NotFoundScreen';

export function CourseScreen() {
  const { courseId = '' } = useParams();
  const course = getCourse(courseId);
  if (!course || course.status !== 'available') return <NotFoundScreen />;
  return <CourseOverview courseId={course.id} />;
}

function CourseOverview({ courseId }: { courseId: string }) {
  const course = getCourse(courseId)!;
  const { steps, doneCount, total, complete, next } = useCourseProgress(course);
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link to="/courses" className="text-pine-700 hover:underline">Courses</Link>
        <span aria-hidden>/</span>
        <span>{TRACK_LABEL[course.track]}</span>
        <span aria-hidden>·</span>
        <span>{course.minutes} min</span>
      </div>
      <h1 className="text-3xl font-medium leading-tight sm:text-4xl">{course.title}</h1>
      <p className="mt-2 text-muted">{course.summary}</p>

      {course.outcomes.length > 0 && (
        <ul className="mt-5 grid gap-2 sm:grid-cols-2">
          {course.outcomes.map((o) => (
            <li key={o} className="flex gap-2 text-base">
              <StatusIcon status="done" className="mt-1 h-4 w-4 shrink-0 text-lime" />
              <span>{o}</span>
            </li>
          ))}
        </ul>
      )}

      <Card className="mt-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-medium">{doneCount} of {total} steps done</h2>
          {complete && <Badge tone="good">Course complete</Badge>}
        </div>
        <ol className="space-y-2">
          {steps.map((s, i) => (
            <li key={s.key}>
              <Link
                to={s.path}
                className="flex items-center gap-3 rounded-lg border border-line bg-paper/40 p-3 transition-colors hover:border-pine-500"
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium ${s.done ? 'bg-good text-white' : s === next ? 'bg-lime text-on-lime' : 'bg-line text-muted'}`}
                >
                  {s.done ? <StatusIcon status="done" className="h-4 w-4" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-muted">{s.kindLabel}</span>
                  <span className="block font-medium">{s.title}</span>
                </span>
                {s.result && <span className="shrink-0 text-sm text-muted">{s.result}</span>}
              </Link>
            </li>
          ))}
        </ol>
        {next && (
          <div className="mt-4">
            <ButtonLink to={next.path}>{doneCount ? `Continue: ${next.title}` : 'Start the course'}</ButtonLink>
          </div>
        )}
      </Card>

      {course.sapEquivalents.length > 0 && (
        <p className="mt-4 text-sm text-muted">
          In SAP S/4HANA, the same work happens in {course.sapEquivalents.join(', ')}. The Workbench uses its own codes
          and also accepts these. Ridgeline is not affiliated with SAP SE; SAP and S/4HANA are trademarks of SAP SE.
        </p>
      )}
    </div>
  );
}

export function QuickCheckScreen() {
  const { courseId = '', checkId = '' } = useParams();
  const course = getCourse(courseId);
  const step = course?.steps.find((s) => s.type === 'check' && s.id === checkId);
  if (!course || !step || step.type !== 'check') return <NotFoundScreen />;
  return <QuickCheck key={checkId} courseId={course.id} courseTitle={course.title} title={step.title} checkId={step.id} questions={step.questions} />;
}

function QuickCheck({ courseId, courseTitle, title, checkId, questions }: {
  courseId: string;
  courseTitle: string;
  title: string;
  checkId: string;
  questions: { q: string; options: string[]; answer: number; why: string }[];
}) {
  const [picked, setPicked] = useState<(number | null)[]>(() => questions.map(() => null));
  const [submitted, setSubmitted] = useState(false);
  const recordCheck = useProgress((s) => s.recordCheck);
  const correct = picked.filter((p, i) => p === questions[i].answer).length;
  const allAnswered = picked.every((p) => p !== null);

  const submit = () => {
    setSubmitted(true);
    recordCheck(checkKey(courseId, checkId), correct, questions.length);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-2 text-sm text-muted">
        <Link to={`/course/${courseId}`} className="text-pine-700 hover:underline">{courseTitle}</Link>
      </div>
      <h1 className="text-3xl font-medium leading-tight">{title}</h1>
      <p className="mt-2 text-muted">{questions.length} questions. Pick one answer each, then check them.</p>

      <ol className="mt-6 space-y-4">
        {questions.map((q, qi) => (
          <li key={qi}>
            <Card>
              <fieldset>
                <legend className="mb-3 font-medium">
                  <span className="mr-2 text-muted">{qi + 1}.</span>
                  {q.q}
                </legend>
                <div className="grid gap-2">
                  {q.options.map((o, oi) => {
                    const chosen = picked[qi] === oi;
                    const right = submitted && oi === q.answer;
                    const wrong = submitted && chosen && oi !== q.answer;
                    return (
                      <label
                        key={oi}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${right ? 'border-good/50 bg-good-50' : wrong ? 'border-coral/40 bg-coral-50' : chosen ? 'border-pine-500 bg-pine-50' : 'border-line hover:border-pine-500/50'}`}
                      >
                        <input
                          type="radio"
                          name={`q${qi}`}
                          className="mt-1 accent-[#c9f27a]"
                          checked={chosen}
                          disabled={submitted}
                          onChange={() => setPicked((p) => p.map((v, i) => (i === qi ? oi : v)))}
                        />
                        <span>{o}</span>
                      </label>
                    );
                  })}
                </div>
                {submitted && (
                  <p className={`mt-3 text-base ${picked[qi] === q.answer ? 'text-good' : 'text-[#ff8a75]'}`}>
                    {picked[qi] === q.answer ? 'Right. ' : 'Not quite. '}
                    <span className="text-ink/85">{q.why}</span>
                  </p>
                )}
              </fieldset>
            </Card>
          </li>
        ))}
      </ol>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {submitted ? (
          <>
            <span className="font-display text-2xl">{correct} <span className="text-base text-muted">/ {questions.length} right</span></span>
            <span className="flex-1" />
            <Button variant="secondary" onClick={() => { setPicked(questions.map(() => null)); setSubmitted(false); }}>Try again</Button>
            <ButtonLink to={`/course/${courseId}`}>Back to course</ButtonLink>
          </>
        ) : (
          <Button onClick={submit} disabled={!allAnswered}>Check answers</Button>
        )}
      </div>
    </div>
  );
}
