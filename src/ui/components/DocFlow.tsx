// The document-flow diagram: one chip per document from requisition to
// payment, each labeled with its status (icon + word, never color alone).
// Used in lessons, the Pipeline tab and the debrief, so all three share one picture.

import type { DocFlow as DocFlowData, FlowStatus, FlowStep, FlowStepKind } from '../../engine';
import { Doc } from './DocText';

export const STEP_LABEL: Record<FlowStepKind, string> = {
  requisition: 'Requisition',
  po: 'Purchase order',
  shipment: 'Shipment',
  receipt: 'Goods receipt',
  invoice: 'Invoice',
  payment: 'Payment',
  salesOrder: 'Sales order',
  delivery: 'Delivery',
  goodsIssue: 'Goods issue',
  claim: 'Proof of delivery',
  billing: 'Billing',
  customerPayment: 'Customer payment',
};

const STATUS_STYLE: Record<FlowStatus, { box: string; text: string; word: string }> = {
  done: { box: 'border-good/30 bg-good-50', text: 'text-good', word: 'Done' },
  waiting: { box: 'border-pine-200 bg-surface', text: 'text-pine-700', word: 'Waiting' },
  late: { box: 'border-amber/50 bg-amber-50', text: 'text-amber', word: 'Late' },
  blocked: { box: 'border-coral/50 bg-coral-50', text: 'text-[#ff8a75]', word: 'Blocked' },
  problem: { box: 'border-coral/40 bg-coral-50', text: 'text-[#ff8a75]', word: 'Problem' },
  skipped: { box: 'border-dashed border-amber/60 bg-surface', text: 'text-amber', word: 'Skipped' },
  pending: { box: 'border-dashed border-line bg-surface', text: 'text-muted', word: 'Not started' },
  cancelled: { box: 'border-line bg-paper', text: 'text-muted', word: 'Cancelled' },
};

export function StatusIcon({ status, className = '' }: { status: FlowStatus; className?: string }) {
  const common = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, className: `shrink-0 ${className}` };
  switch (status) {
    case 'done':
      return <svg {...common}><path d="M3 8.5l3 3 7-7" /></svg>;
    case 'waiting':
      return <svg {...common}><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></svg>;
    case 'late':
      return <svg {...common}><circle cx="8" cy="8" r="6" /><path d="M8 4.5v4M8 11.2v.1" /></svg>;
    case 'blocked':
      return <svg {...common}><circle cx="8" cy="8" r="6" /><path d="M3.8 12.2l8.4-8.4" /></svg>;
    case 'problem':
      return <svg {...common}><path d="M8 2l6.5 11.5h-13z" /><path d="M8 6.5v3M8 11.6v.1" /></svg>;
    case 'skipped':
      return <svg {...common}><path d="M2 10c1.5-4 6-5.5 9.5-3.5L14 8" /><path d="M14 4v4h-4" /></svg>;
    case 'pending':
      return <svg {...common}><circle cx="8" cy="8" r="5.5" strokeDasharray="2.5 2.5" /></svg>;
    case 'cancelled':
      return <svg {...common}><path d="M4 4l8 8M12 4l-8 8" /></svg>;
  }
}

export type DocFlowProps = {
  steps: Pick<FlowStep, 'kind' | 'status' | 'docId' | 'label' | 'detail'>[];
  /** Steps to draw attention to. The rest are dimmed. */
  highlight?: FlowStepKind[];
  compact?: boolean;
  /** Makes chips with a document clickable. */
  onSelect?: (step: DocFlowProps['steps'][number]) => void;
  label?: string;
};

export function DocFlow({ steps, highlight = [], compact = false, onSelect, label = 'Document flow' }: DocFlowProps) {
  return (
    // Container query: a single row only when the flow itself has room (about 900px),
    // otherwise a 2- or 3-column grid read left to right.
    <div className="@container">
    <ol aria-label={label} className="grid grid-cols-2 gap-2 @md:grid-cols-3 @4xl:flex @4xl:items-stretch @4xl:gap-0">
      {steps.map((step, i) => {
        const style = STATUS_STYLE[step.status];
        const focused = highlight.includes(step.kind);
        const dimmed = highlight.length > 0 && !focused;
        const clickable = !!onSelect && step.status !== 'pending' && step.status !== 'cancelled';
        const body = (
          <>
            <div className="text-xs font-medium text-muted">{i + 1}. {STEP_LABEL[step.kind]}</div>
            {!compact && <div className="truncate font-medium ">{step.docId ? <Doc>{step.docId}</Doc> : ' '}</div>}
            <div className={`mt-0.5 flex items-center gap-1 text-sm font-medium ${style.text}`}>
              <StatusIcon status={step.status} />
              <span className="sr-only">{style.word}:</span>
              <span className={step.status === 'cancelled' ? 'line-through' : ''}>{step.label}</span>
            </div>
            {step.detail && <div className="mt-0.5 text-xs leading-snug text-muted">{step.detail}</div>}
            {compact && step.docId && <div className="mt-0.5 text-xs text-muted"><Doc>{step.docId}</Doc></div>}
          </>
        );
        const box = `flow-chip h-full w-full rounded-lg border-2 text-left ${compact ? 'p-2' : 'p-2.5'} ${style.box} ${
          focused ? 'ring-2 ring-pine-500 ring-offset-2' : ''
        } ${dimmed ? 'opacity-55' : ''}`;
        return (
          <li key={`${step.kind}-${step.status}-${step.label}`} className="flex min-w-0 items-stretch @4xl:flex-1">
            {i > 0 && (
              <span aria-hidden className="hidden w-5 shrink-0 items-center justify-center text-pine-200 @4xl:flex">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 6h8M7 3l3 3-3 3" /></svg>
              </span>
            )}
            {clickable ? (
              <button type="button" className={`${box} hover:border-pine-500`} onClick={() => onSelect(step)}>{body}</button>
            ) : (
              <div className={box}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
    </div>
  );
}

/** A flow from the simulation, with a header naming the PO. */
export function DocFlowCard({ flow, highlight, compact, onSelect, note }: {
  flow: DocFlowData;
  highlight?: FlowStepKind[];
  compact?: boolean;
  onSelect?: DocFlowProps['onSelect'];
  note?: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-base">
        <span className="font-medium"><Doc>{flow.poId}</Doc></span>
        <span className="text-muted">{flow.vendorName} · {flow.summary}</span>
        {note && <span className="ml-auto text-sm text-muted">{note}</span>}
      </div>
      <DocFlow steps={flow.steps} highlight={highlight} compact={compact} onSelect={onSelect} label={`Document flow for ${flow.poId}`} />
    </div>
  );
}

/** Explains the chip statuses. */
export function DocFlowLegend() {
  const shown: FlowStatus[] = ['done', 'waiting', 'late', 'blocked', 'problem', 'skipped'];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {shown.map((s) => (
        <li key={s} className={`flex items-center gap-1 ${STATUS_STYLE[s].text}`}>
          <StatusIcon status={s} /> {STATUS_STYLE[s].word}
        </li>
      ))}
    </ul>
  );
}
