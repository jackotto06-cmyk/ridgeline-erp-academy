// One retrieval question, used by the lesson quick check, the "predict first"
// question and the stand-up review. Feedback always shows the right answer and
// why, because right/wrong alone teaches little.

import { useId, useState, type ReactNode } from 'react';
import type { LessonCheck } from '../../content/schema';
import { isNumericCorrect, parseNumber } from '../../progress/review';
import { Button, Card } from './ui';
import { Md } from './Md';

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** The right answer as text, e.g. "$5,520" or "Block: price variance". */
export function answerText(check: LessonCheck): string {
  if (check.kind === 'choice') return check.options[check.answer];
  // "Week 7" needs a space; "$5,520" and "80%" do not.
  const pre = check.prefix ? check.prefix + (/[a-z]$/i.test(check.prefix) ? ' ' : '') : '';
  const post = check.suffix ? (/^[a-z]/i.test(check.suffix) ? ' ' : '') + check.suffix : '';
  return `${pre}${fmt(check.answer)}${post}`;
}

export function CheckQuestion({
  check,
  number,
  onAnswer,
  predict = false,
  footer,
  initial,
}: {
  check: LessonCheck;
  /** Shown before the prompt, e.g. "1." */
  number?: number;
  onAnswer?: (correct: boolean, picked: string) => void;
  /** A "predict first" question: no right or wrong is shown yet. */
  predict?: boolean;
  /** Extra content under the feedback, e.g. a link back to the lesson screen. */
  footer?: (correct: boolean) => ReactNode;
  /** A previous answer to show as already submitted (option index or typed text). */
  initial?: string;
}) {
  const uid = useId();
  const [choice, setChoice] = useState<number | null>(() => (initial !== undefined && check.kind === 'choice' ? Number(initial) : null));
  const [typed, setTyped] = useState(() => (initial !== undefined && check.kind === 'numeric' ? initial : ''));
  const [submitted, setSubmitted] = useState(initial !== undefined);

  const correct =
    check.kind === 'choice' ? choice === check.answer : isNumericCorrect(typed, check.answer, check.tolerance);
  const ready = check.kind === 'choice' ? choice !== null : parseNumber(typed) !== null;

  const submit = () => {
    if (!ready || submitted) return;
    setSubmitted(true);
    onAnswer?.(correct, check.kind === 'choice' ? String(choice) : typed);
  };

  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset>
          <legend className="mb-3 font-medium">
            {number !== undefined && <span className="mr-2 text-muted">{number}.</span>}
            {check.prompt}
          </legend>

          {check.kind === 'choice' ? (
            <div className="grid gap-2">
              {check.options.map((o, oi) => {
                const chosen = choice === oi;
                const right = submitted && !predict && oi === check.answer;
                const wrong = submitted && !predict && chosen && oi !== check.answer;
                return (
                  <label
                    key={oi}
                    className={`flex items-start gap-3 rounded-lg border p-3 ${submitted ? '' : 'cursor-pointer'} ${right ? 'border-good/50 bg-good-50' : wrong ? 'border-coral/40 bg-coral-50' : chosen ? 'border-pine-500 bg-pine-50' : 'border-line hover:border-pine-500/50'}`}
                  >
                    <input
                      type="radio"
                      name={`${uid}-choice`}
                      className="mt-1 h-4 w-4 accent-[#c9f27a]"
                      checked={chosen}
                      disabled={submitted}
                      onChange={() => setChoice(oi)}
                    />
                    <span>{o}</span>
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${uid}-num`} className="sr-only">Your answer</label>
              {check.prefix && <span className="text-muted">{check.prefix}</span>}
              <input
                id={`${uid}-num`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={typed}
                disabled={submitted}
                onChange={(e) => setTyped(e.target.value)}
                className={`min-h-11 w-40 rounded-lg border bg-paper px-3 text-base tabular-nums ${submitted ? (correct ? 'border-good/50' : 'border-coral/40') : 'border-line'}`}
              />
              {check.suffix && <span className="text-muted">{check.suffix}</span>}
            </div>
          )}
        </fieldset>

        {!submitted && (
          <div className="mt-4">
            <Button type="submit" disabled={!ready} variant="secondary">
              {predict ? 'Lock in my guess' : 'Check'}
            </Button>
          </div>
        )}

        {submitted && !predict && (
          <div className="mt-4 text-base" role="status">
            <p className={correct ? 'text-good' : 'text-[#ff8a75]'}>
              {correct ? 'Right.' : `Not quite. The answer is ${answerText(check)}.`}
            </p>
            <Md text={check.explain} className="mt-1 text-ink/85" />
            {footer?.(correct)}
          </div>
        )}
        {submitted && predict && (
          <div className="mt-4 text-base text-muted" role="status">
            {footer?.(correct)}
          </div>
        )}
      </form>
    </Card>
  );
}
