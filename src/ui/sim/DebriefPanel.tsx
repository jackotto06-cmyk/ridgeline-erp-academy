// The guided debrief: for each missed target, the chain from outcome back to
// the decision that caused it, drawn on the same document-flow chips used in
// lessons and the Pipeline tab, plus one tip and a way to retry.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { buildDocFlow, type CauseChain, type ChainLink, type FixKind, type SimState } from '../../engine';
import type { TargetResult } from '../../content/scoring';
import { lessons } from '../../content/loader';
import type { Prediction } from '../../progress/progressStore';
import { Button, Card } from '../components/ui';
import { DocFlowCard } from '../components/DocFlow';

export const FIX_LABEL: Record<FixKind, string> = {
  'order-earlier': 'Order earlier, counting back from the vendor’s lead time',
  'reliable-vendor': 'Pick the more reliable vendor when timing is tight',
  'react-to-late': 'React to a late delivery right away: expedite or buy from a backup',
  'post-receipts': 'Post goods receipts the week deliveries arrive',
  'dispute-invoices': 'Dispute invoices that fail the 3-way match instead of paying them',
  'pay-on-time': 'Pay matched invoices before they are due',
  'smaller-orders': 'Order smaller amounts, more often',
  'use-requisitions': 'Start every purchase with an approved requisition',
};

const ROLE: Record<ChainLink['role'], { label: string; dot: string }> = {
  outcome: { label: 'What happened', dot: 'bg-coral' },
  cause: { label: 'Because', dot: 'bg-amber' },
  decision: { label: 'The decision', dot: 'bg-pine-800' },
};

export type LessonTipData = { text: string; lessonId: string; screen: number };

export function LessonTip({ tip }: { tip: LessonTipData }) {
  const lesson = lessons.get(tip.lessonId);
  return (
    <div className="rounded-lg border border-pine-200 bg-lime/60 p-3 text-[15px]">
      <div className="mb-0.5 text-[13px] font-semibold">Try instead</div>
      <p>{tip.text}</p>
      {lesson && (
        <Link className="mt-1 inline-block font-semibold text-pine-700 underline" to={`/lesson/${tip.lessonId}?screen=${tip.screen + 1}`}>
          Review: {lesson.title}, screen {tip.screen + 1} of {lesson.screens.length}
        </Link>
      )}
    </div>
  );
}

export function ChainView({ chain, state, onJumpToWeek, onReplay }: {
  chain: CauseChain;
  state: SimState;
  onJumpToWeek?: (week: number) => void;
  onReplay?: (week: number) => void;
}) {
  const flow = chain.poId ? buildDocFlow(state, chain.poId) : undefined;
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <h4 className="mb-3 font-display font-bold">{chain.title}</h4>
      <ol className="relative space-y-3 border-l-2 border-line pl-5">
        {chain.links.map((l, i) => (
          <li key={i} className="relative text-[15px]">
            <span aria-hidden className={`absolute -left-[27px] top-1.5 h-3 w-3 rounded-full ring-4 ring-white ${ROLE[l.role].dot}`} />
            <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
              {ROLE[l.role].label}
              {l.week !== undefined && onJumpToWeek && (
                <>
                  {' · '}
                  <button type="button" className="font-semibold normal-case tracking-normal text-pine-700 underline" onClick={() => onJumpToWeek(l.week!)}>
                    week {l.week} in the log
                  </button>
                </>
              )}
            </div>
            <p className={l.role === 'decision' ? 'font-semibold' : ''}>{l.text}</p>
          </li>
        ))}
      </ol>
      {flow && (
        <div className="mt-4">
          <DocFlowCard flow={flow} highlight={chain.focus} compact />
        </div>
      )}
      {onReplay && (
        <div className="mt-3">
          <Button variant="secondary" onClick={() => onReplay(chain.retryWeek)}>Replay from week {chain.retryWeek}</Button>
        </div>
      )}
    </div>
  );
}

/** Debrief for a run-the-business round. */
export function RunDebrief({ state, results, chains, tips, points, prediction, pending, onPredict, onJumpToWeek, onReplay }: {
  state: SimState;
  results: TargetResult[];
  chains: CauseChain[];
  tips: (LessonTipData & { kpi: string })[];
  points: number;
  /** The prediction made before this attempt. */
  prediction?: Prediction;
  /** The prediction already chosen for the next attempt. */
  pending?: Prediction;
  onPredict: (p: Prediction | null) => void;
  onJumpToWeek: (week: number) => void;
  /** Absent when this run cannot be replayed (saved before replays existed). */
  onReplay?: (week: number) => void;
}) {
  const missed = results.filter((r) => !r.met);
  const shown = new Set<string>();
  const sections = missed.map((r) => {
    const mine = chains.filter((c) => c.kpis.includes(r.kpi as CauseChain['kpis'][number]));
    const fresh = mine.filter((c) => !shown.has(c.id));
    fresh.forEach((c) => shown.add(c.id));
    return { target: r, fresh, repeat: mine.length > 0 && fresh.length === 0, tip: tips.find((t) => t.kpi === r.kpi) };
  });
  const fixes = [...new Set(sections.flatMap((s) => s.fresh.map((c) => c.fix)))];
  const options: { change: string; label: string }[] = [
    ...fixes.map((f) => ({ change: f, label: FIX_LABEL[f] })),
    ...(Object.keys(FIX_LABEL) as FixKind[]).filter((f) => !fixes.includes(f)).slice(0, Math.max(0, 3 - fixes.length)).map((f) => ({ change: f, label: FIX_LABEL[f] })),
    { change: 'other', label: 'Something else' },
  ];
  const earliest = Math.min(...sections.flatMap((s) => s.fresh.map((c) => c.retryWeek)));

  return (
    <section aria-labelledby="debrief-title" className="space-y-4">
      <div>
        <h2 id="debrief-title" className="text-2xl font-bold">Debrief: what happened and why</h2>
        <p className="text-muted">
          {missed.length
            ? 'Each missed target is traced back to the decision behind it. Read each chain top to bottom, from what went wrong back to the decision that caused it.'
            : 'Every target met. Nothing to fix this time.'}
        </p>
      </div>

      {prediction && (
        <div className="rounded-xl border border-pine-200 bg-pine-50 p-4 text-[15px]">
          <div className="text-[13px] font-semibold text-muted">Your plan before this attempt</div>
          <p className="font-semibold">{prediction.label}</p>
          <p>
            Score {prediction.fromPoints} → {points}.{' '}
            {points > prediction.fromPoints ? 'It worked.' : points === prediction.fromPoints ? 'No change yet: look at what is still missed below.' : 'It got worse: check whether the change caused a new problem.'}
          </p>
        </div>
      )}

      {sections.map(({ target, fresh, repeat, tip }) => (
        <Card key={target.kpi}>
          <div className="mb-3 flex items-start gap-3">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-coral text-sm font-bold text-white" aria-hidden>✗</span>
            <div>
              <h3 className="font-bold">{target.label}</h3>
              <div className="text-[13px] text-muted">Missed: {target.points} points</div>
            </div>
          </div>
          <div className="space-y-3">
            {fresh.map((c) => <ChainView key={c.id} chain={c} state={state} onJumpToWeek={onJumpToWeek} onReplay={onReplay} />)}
            {repeat && <p className="text-[15px] text-muted">Same cause as above.</p>}
            {!fresh.length && !repeat && <p className="text-[15px] text-muted">No single decision explains this one; it built up over the round.</p>}
            {tip && <LessonTip tip={tip} />}
          </div>
        </Card>
      ))}

      {missed.length > 0 && (
        <Card>
          <h3 className="mb-1 text-lg font-bold">Before you retry: what will you change?</h3>
          <p className="mb-3 text-[15px] text-muted">Pick one. Your next result will show whether it worked.</p>
          <fieldset className="space-y-2">
            <legend className="sr-only">What will you change?</legend>
            {options.map((o) => (
              <label key={o.change} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-[15px] ${pending?.change === o.change ? 'border-pine-500 bg-pine-50' : 'border-line'}`}>
                <input
                  type="radio"
                  name="prediction"
                  className="mt-1 h-4 w-4 accent-[#00463c]"
                  checked={pending?.change === o.change}
                  onChange={() => onPredict({ change: o.change, label: o.label, fromPoints: points, madeAt: new Date().toISOString() })}
                />
                {o.label}
              </label>
            ))}
          </fieldset>
          {onReplay && Number.isFinite(earliest) && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={() => onReplay(earliest)}>Replay from week {earliest}</Button>
              <span className="text-[13px] text-muted">Your earlier weeks are replayed exactly; you take over from week {earliest}.</span>
            </div>
          )}
        </Card>
      )}
    </section>
  );
}

export type Alternative = { label: string; otif: string; cost: string; lost: number; points: number };

/** Lighter debrief for a single decision: why it turned out this way, and what the best other option did. */
export function DecisionDebrief({ state, chains, best, tip }: {
  state: SimState;
  chains: CauseChain[];
  best?: Alternative;
  tip?: LessonTipData;
}) {
  const [open, setOpen] = useState(true);
  if (!chains.length && !best && !tip) return null;
  return (
    <Card>
      <div className="flex items-center gap-3">
        <h3 className="flex-1 text-lg font-bold">Debrief: why it turned out this way</h3>
        <Button variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'Hide' : 'Show'}</Button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          {chains.map((c) => <ChainView key={c.id} chain={c} state={state} />)}
          {!chains.length && <p className="text-[15px] text-muted">Every customer order shipped on time and in full.</p>}
          {best && (
            <div className="rounded-lg border border-line bg-paper p-3 text-[15px]">
              <div className="text-[13px] font-semibold text-muted">If you had chosen “{best.label}”</div>
              <p>OTIF {best.otif}, extra cost {best.cost}, {best.lost} lost order{best.lost === 1 ? '' : 's'}, worth {best.points} points.</p>
            </div>
          )}
          {tip && <LessonTip tip={tip} />}
        </div>
      )}
    </Card>
  );
}
