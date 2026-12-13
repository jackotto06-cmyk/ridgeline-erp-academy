import { useMemo, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ProcessOrderActivity } from '../../content/schema';
import { scoreOrder } from '../../content/scoring';
import { Button, Card } from '../components/ui';
import { StatusIcon } from '../components/DocFlow';
import { ResultBanner, type ActivityProps } from '../screens/ActivityScreen';

/** Deterministic shuffle that never returns the correct order. */
function shuffled(ids: string[], seedText: string): string[] {
  let seed = [...seedText].reduce((s, c) => (s * 31 + c.charCodeAt(0)) | 0, 7);
  const rand = () => ((seed = (seed * 1103515245 + 12345) | 0) >>> 0) / 4294967296;
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.every((id, i) => id === ids[i])) out.reverse();
  return out;
}

export function ProcessOrder({ activity, onDone, onContinue, continueLabel }: ActivityProps<ProcessOrderActivity>) {
  const start = useMemo(() => shuffled(activity.correctOrder, activity.id), [activity]);
  const [order, setOrder] = useState(start);
  const [checked, setChecked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const steps = new Map(activity.steps.map((s) => [s.id, s]));

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    setOrder((o) => arrayMove(o, o.indexOf(String(e.active.id)), o.indexOf(String(e.over!.id))));
  };
  const move = (i: number, d: number) => setOrder((o) => arrayMove(o, i, i + d));
  const check = () => {
    const points = scoreOrder(order, activity.correctOrder, activity.scoring.maxPoints);
    setChecked(points);
    onDone(points);
  };
  const retry = () => {
    setChecked(null);
    setAttempt((a) => a + 1);
    setOrder(shuffled(activity.correctOrder, activity.id + attempt));
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card>
        <p className="mb-4 text-base text-muted">
          Drag a step, or use the arrow buttons. Keyboard: focus a step, press Space, move with the arrow keys, press Space again.
        </p>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ol className="space-y-2">
              {order.map((id, i) => (
                <SortableStep
                  key={id}
                  id={id}
                  index={i}
                  label={steps.get(id)!.label}
                  status={checked === null ? null : activity.correctOrder[i] === id}
                  hint={checked !== null && activity.correctOrder[i] !== id ? steps.get(id)!.hint : undefined}
                  disabled={checked !== null}
                  onUp={i > 0 ? () => move(i, -1) : undefined}
                  onDown={i < order.length - 1 ? () => move(i, 1) : undefined}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        {checked === null && (
          <div className="mt-5 flex justify-end">
            <Button onClick={check}>Check my order</Button>
          </div>
        )}
      </Card>

      <div className="space-y-4">
        {checked !== null ? (
          <>
            <ResultBanner
              points={checked}
              max={activity.scoring.maxPoints}
              passAt={activity.scoring.passAt}
              onRetry={retry}
              onContinue={onContinue}
              continueLabel={continueLabel}
            />
            <Card>
              <h2 className="mb-2 text-lg font-medium">The correct order</h2>
              <ol className="list-decimal space-y-1 pl-5">
                {activity.correctOrder.map((id) => <li key={id}>{steps.get(id)!.label}</li>)}
              </ol>
              <p className="mt-4 text-muted">{activity.explanation}</p>
            </Card>
          </>
        ) : (
          <Card>
            <h2 className="mb-2 text-lg font-medium">How it is scored</h2>
            <p className="text-muted">
              Each step in the right position earns its share of the points. You need {activity.scoring.passAt} to pass, and you
              can try again as often as you like.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

function SortableStep({ id, index, label, status, hint, disabled, onUp, onDown }: {
  id: string; index: number; label: string; status: boolean | null; hint?: string; disabled: boolean;
  onUp?: () => void; onDown?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const tone = status === null ? 'border-line bg-surface' : status ? 'border-good/40 bg-good-50' : 'border-coral/40 bg-coral-50';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-3 rounded-lg border p-2 pl-3 ${tone} ${isDragging ? 'relative z-10 shadow-lg' : ''}`}
    >
      <span className="w-6 shrink-0 text-center font-display font-medium text-muted">{index + 1}</span>
      <div
        {...attributes}
        {...listeners}
        className={`min-w-0 flex-1 rounded py-2 ${disabled ? '' : 'cursor-grab touch-none active:cursor-grabbing'}`}
        aria-label={`Step: ${label}`}
      >
        <div className="font-medium">{label}</div>
        {hint && <div className="text-sm text-[#ff8a75]">Hint: {hint}</div>}
      </div>
      {!disabled && (
        <div className="flex shrink-0 gap-1">
          <button type="button" className="h-11 w-11 rounded-lg border border-line bg-surface text-lg disabled:opacity-30" disabled={!onUp} onClick={onUp} aria-label={`Move "${label}" up`}>↑</button>
          <button type="button" className="h-11 w-11 rounded-lg border border-line bg-surface text-lg disabled:opacity-30" disabled={!onDown} onClick={onDown} aria-label={`Move "${label}" down`}>↓</button>
        </div>
      )}
      {status !== null && <span className={`shrink-0 pr-2 ${status ? 'text-good' : 'text-[#ff8a75]'}`}><StatusIcon status={status ? 'done' : 'cancelled'} className="h-4 w-4" /><span className="sr-only">{status ? 'Correct' : 'Wrong'}</span></span>}
    </li>
  );
}
