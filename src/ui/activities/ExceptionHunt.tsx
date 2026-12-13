import { useState } from 'react';
import type { ExceptionHuntActivity } from '../../content/schema';
import { masterData } from '../../content/loader';
import { Badge, Button, Card } from '../components/ui';
import { money2 } from '../components/format';
import { ResultBanner, type ActivityProps } from '../screens/ActivityScreen';
import { Doc, docText } from '../components/DocText';

const nameOf = (id: string) => masterData.materials.find((m) => m.id === id)?.name ?? id;

export function ExceptionHunt({ activity, onDone, onContinue, continueLabel }: ActivityProps<ExceptionHuntActivity>) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [points, setPoints] = useState<number | null>(null);
  const done = points !== null;
  const allAnswered = activity.cases.every((c) => answers[c.id]);

  const submit = () => {
    const right = activity.cases.filter((c) => answers[c.id] === c.answer).length;
    const p = Math.round((right / activity.cases.length) * activity.scoring.maxPoints);
    setPoints(p);
    onDone(p);
  };

  return (
    <div className="space-y-5">
      <Card className="bg-pine-50">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-base">
          {activity.reasons.map((r) => (
            <div key={r.id}><span className="font-medium">{r.label}:</span> <span className="text-muted">{r.action}</span></div>
          ))}
        </div>
      </Card>

      {activity.cases.map((c, i) => {
        const chosen = answers[c.id];
        const right = done && chosen === c.answer;
        return (
          <Card key={c.id} className={done ? (right ? 'border-good/40' : 'border-coral/40') : ''}>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-medium">Invoice {i + 1}: <Doc>{c.invoice.id}</Doc></h2>
              <span className="text-muted">from {c.vendorName}</span>
              {done && <Badge tone={right ? 'good' : 'bad'}>{right ? 'Correct' : 'Not quite'}</Badge>}
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <DocTable title={`Purchase order ${c.po.id}`} rows={c.po.lines.map((l) => [nameOf(l.materialId), `${l.qty}`, money2(l.unitPrice)])} head={['Material', 'Qty', 'Price']} />
              {c.receipt ? (
                <DocTable
                  title={`Goods receipt ${c.receipt.id}`}
                  rows={c.receipt.lines.map((l) => [nameOf(l.materialId), `${l.qtyReceived}`, `${l.qtyDamaged}`])}
                  head={['Material', 'Good', 'Damaged']}
                />
              ) : (
                <div className="rounded-lg border border-dashed border-coral/40 bg-coral-50 p-3">
                  <div className="text-sm font-medium">Goods receipt</div>
                  <p className="mt-2 text-base">None posted for <Doc>{c.po.id}</Doc></p>
                </div>
              )}
              <DocTable
                title={`Invoice ${c.invoice.id}`}
                rows={c.invoice.lines.map((l) => [nameOf(l.materialId), `${l.qty}`, money2(l.unitPrice)])}
                head={['Material', 'Qty', 'Price']}
                total={money2(c.invoice.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}
              />
            </div>

            <fieldset className="mt-4" disabled={done}>
              <legend className="mb-2 text-base font-medium">What should AP do with it?</legend>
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
                      {r.action}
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
          {!allAnswered && <span className="text-base text-muted">Decide on all {activity.cases.length} invoices to submit</span>}
          <Button disabled={!allAnswered} onClick={submit}>Submit decisions</Button>
        </div>
      )}
    </div>
  );
}

function DocTable({ title, head, rows, total }: { title: string; head: string[]; rows: string[][]; total?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-paper p-3">
      <div className="mb-2 text-sm font-medium">{docText(title)}</div>
      <table className="w-full text-[14px]">
        <thead>
          <tr className="text-left text-muted">{head.map((h, i) => <th key={h} className={`pb-1 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} className={`py-0.5 ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>
          ))}
        </tbody>
        {total && (
          <tfoot>
            <tr className="border-t border-line font-medium"><td className="pt-1">Total</td><td /><td className="pt-1 text-right tabular-nums">{total}</td></tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
