import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-pine-800 text-white hover:bg-pine-700 disabled:bg-pine-200 disabled:text-pine-800/60',
  secondary: 'bg-white text-pine-800 border border-pine-200 hover:bg-pine-50 disabled:opacity-50',
  ghost: 'text-pine-800 hover:bg-pine-50 disabled:opacity-50',
  danger: 'bg-white text-coral border border-coral/40 hover:bg-coral-50 disabled:opacity-50',
};

const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed';

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = 'primary', className = '', ...props }: LinkProps & { variant?: Variant }) {
  return <Link className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 rounded-xl border border-line bg-white p-5 shadow-sm ${className}`}>{children}</div>;
}

type Tone = 'neutral' | 'good' | 'warning' | 'bad' | 'brand';
const TONES: Record<Tone, string> = {
  neutral: 'bg-paper text-muted border-line',
  good: 'bg-good-50 text-good border-good/20',
  warning: 'bg-amber-50 text-amber border-amber/25',
  bad: 'bg-coral-50 text-[#c2412d] border-coral/30',
  brand: 'bg-lime text-pine-800 border-pine-200',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[13px] font-medium ${TONES[tone]}`}>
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
  const color = tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-[#c2412d]' : tone === 'warning' ? 'text-amber' : 'text-ink';
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white p-4">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={`font-display text-2xl font-bold ${color}`}>{value}</div>
      {note && <div className="mt-0.5 text-[13px] text-muted">{note}</div>}
    </div>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      {eyebrow && <div className="mb-1 text-sm font-medium text-pine-500">{eyebrow}</div>}
      <h1 className="text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
      {children && <div className="mt-2 max-w-2xl text-muted">{children}</div>}
    </div>
  );
}
