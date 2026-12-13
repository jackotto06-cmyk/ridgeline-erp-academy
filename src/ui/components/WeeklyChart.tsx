// Small dependency-free SVG charts for weekly KPIs.

import type { WeeklyKpis } from '../../engine';
import { money, pct } from './format';

export function OtifBars({ history }: { history: WeeklyKpis[] }) {
  return (
    <div className="space-y-2" aria-label="OTIF by week">
      {history.map((k) => {
        const v = k.otif;
        const tone = v === null ? 'bg-line' : v >= 0.9 ? 'bg-good' : v >= 0.7 ? 'bg-amber' : 'bg-coral';
        return (
          <div key={k.week} className="flex items-center gap-3 text-[13px]">
            <div className="w-14 shrink-0 text-muted">Week {k.week}</div>
            <div className="h-4 flex-1 overflow-hidden rounded bg-paper">
              <div className={`h-full rounded ${tone}`} style={{ width: `${v === null ? 0 : Math.max(2, v * 100)}%` }} />
            </div>
            <div className="w-28 shrink-0 text-right">
              {v === null ? 'no orders due' : `${pct(v)} (${k.ordersOnTimeInFull}/${k.ordersDue})`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A line for one money series across weeks. */
export function MoneyLine({ history, pick, label }: { history: WeeklyKpis[]; pick: (k: WeeklyKpis) => number; label: string }) {
  const W = 560;
  const H = 160;
  const pad = { l: 64, r: 16, t: 12, b: 28 };
  const values = history.map(pick);
  if (!values.length) return null;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const x = (i: number) => pad.l + (values.length === 1 ? 0.5 : i / (values.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / span) * (H - pad.t - pad.b);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      {[max, (max + min) / 2, min].map((t, i) => (
        <g key={i}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#dfe6e3" />
          <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#5b6b66">{money(t)}</text>
        </g>
      ))}
      <path d={d} fill="none" stroke="#137a66" strokeWidth="2.5" strokeLinejoin="round" />
      {values.map((v, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(v)} r="3.5" fill="#00463c" />
          <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="12" fill="#5b6b66">W{history[i].week}</text>
        </g>
      ))}
    </svg>
  );
}
