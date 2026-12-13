import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-paper hover:bg-white disabled:bg-pine-200 disabled:text-muted',
  secondary: 'bg-surface text-ink border border-line hover:border-pine-500/50 hover:bg-pine-50 disabled:opacity-50',
  ghost: 'text-pine-700 hover:bg-pine-50 disabled:opacity-50',
  danger: 'bg-surface text-[#ff8a75] border border-coral/40 hover:bg-coral-50 disabled:opacity-50',
};

const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-base font-medium transition-colors disabled:cursor-not-allowed';

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = 'primary', className = '', ...props }: LinkProps & { variant?: Variant }) {
  return <Link className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 rounded-2xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05),0_0_0_1px_rgb(62_207_142/0.02),0_12px_40px_-20px_rgb(62_207_142/0.25)] ${className}`}>{children}</div>;
}

type Tone = 'neutral' | 'good' | 'warning' | 'bad' | 'brand';
const TONES: Record<Tone, string> = {
  neutral: 'bg-paper text-muted border-line',
  good: 'bg-good-50 text-good border-good/20',
  warning: 'bg-amber-50 text-amber border-amber/25',
  bad: 'bg-coral-50 text-[#ff8a75] border-coral/30',
  brand: 'bg-lime/15 text-lime border-lime/30',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-sm font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pctValue = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={pctValue} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-pine-100">
      <div className="h-full rounded-full bg-pine-500" style={{ width: `${pctValue}%` }} />
    </div>
  );
}

export function KpiTile({ label, value, note, tone = 'neutral' }: { label: string; value: string; note?: string; tone?: Tone }) {
  const color = tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-[#ff8a75]' : tone === 'warning' ? 'text-amber' : 'text-ink';
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05)]">
      <div className="text-sm text-muted">{label}</div>
      <div className={`font-display text-2xl font-medium tabular-nums ${color}`}>{value}</div>
      {note && <div className="mt-0.5 text-sm text-muted">{note}</div>}
    </div>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      {eyebrow && <div className="mb-1 text-sm font-medium text-lime">{eyebrow}</div>}
      <h1 className="text-3xl font-medium leading-tight sm:text-4xl">{title}</h1>
      {children && <div className="mt-2 max-w-2xl text-muted">{children}</div>}
    </div>
  );
}
