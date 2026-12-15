import { useState } from 'react';
import type { RecordAuditActivity } from '../../content/schema';
import { scoreAudit } from '../../content/scoring';
import { Badge, Button, Card } from '../components/ui';
import { ResultBanner, type ActivityProps } from '../screens/ActivityScreen';
import { Doc } from '../components/DocText';

const RECORD_LABEL: Record<RecordAuditActivity['cases'][number]['recordType'], string> = {
  material: 'Material',
  supplier: 'Supplier',
  customer: 'Customer',
  bom: 'Bill of materials',
};

export function RecordAudit({ activity, onDone, onContinue, continueLabel }: ActivityProps<RecordAuditActivity>) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [points, setPoints] = useState<number | null>(null);
  const done = points !== null;
  const allAnswered = activity.cases.every((c) => answers[c.id]);
  const reasonLabel = (id: string) => activity.reasons.find((r) => r.id === id)?.label ?? id;

  const submit = () => {
    const p = scoreAudit(activity, answers);
    setPoints(p);
    onDone(p);
  };

  return (
    <div className="space-y-5">
      <Card className="bg-pine-50">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-base">
          {activity.reasons.map((r) => (
            <div key={r.id}><span className="font-medium">{r.label}:</span> <span className="text-muted">{r.fix}</span></div>
          ))}
        </div>
      </Card>

      {activity.cases.map((c, i) => {
        const [code, ...rest] = c.title.split(' ');
        const chosen = answers[c.id];
        const right = done && chosen === c.answer;
        return (
          <Card key={c.id} className={done ? (right ? 'border-good/40' : 'border-coral/40') : ''}>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted">{i + 1}. {RECORD_LABEL[c.recordType]}</span>
              <h2 className="text-lg font-medium"><Doc>{code}</Doc> {rest.join(' ')}</h2>
              {done && <Badge tone={right ? 'good' : 'bad'}>{right ? 'Correct' : `It was: ${reasonLabel(c.answer)}`}</Badge>}
            </div>

            <div className="grid gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <dl className="min-w-0 rounded-lg border border-line bg-paper p-3 text-[15px]">
                {c.fields.map((f) => (
                  <div key={f.label} className="flex justify-between gap-4 border-b border-line/60 py-1 last:border-0">
                    <dt className="text-muted">{f.label}</dt>
                    <dd className="text-right font-medium tabular-nums">{f.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="rounded-lg border border-dashed border-line p-3">
                <div className="text-sm font-medium">What the business knows</div>
                <p className="mt-1 text-base">{c.context}</p>
              </div>
            </div>

            <fieldset className="mt-4" disabled={done}>
              <legend className="mb-2 text-base font-medium">Your verdict</legend>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {activity.reasons.map((r) => {
                  const isChosen = chosen === r.id;
                  const isAnswer = done && c.answer === r.id;
                  return (
                    <label
                      key={r.id}
                      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-base ${
                        isAnswer ? 'border-good bg-good-50' : isChosen ? 'border-pine-500 bg-pine-50' : 'border-line bg-surface hover:border-pine-200'
                      }`}
                    >
                      <input
                        type="radio"
                        name={c.id}
                        value={r.id}
                        checked={isChosen}
                        onChange={() => setAnswers((a) => ({ ...a, [c.id]: r.id }))}
                        className="h-4 w-4 accent-[#3ecf8e]"
                      />
                      {r.label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {done && <p className="mt-3 rounded-lg bg-paper p-3">{c.explanation}</p>}
          </Card>
        );
      })}

      {done ? (
        <ResultBanner
          points={points}
          max={activity.scoring.maxPoints}
          passAt={activity.scoring.passAt}
          onRetry={() => { setAnswers({}); setPoints(null); }}
          onContinue={onContinue}
          continueLabel={continueLabel}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!allAnswered && <span className="text-base text-muted">Judge all {activity.cases.length} records to submit</span>}
          <Button disabled={!allAnswered} onClick={submit}>Submit verdicts</Button>
        </div>
      )}
    </div>
  );
}
