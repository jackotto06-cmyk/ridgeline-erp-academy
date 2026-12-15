export const money = (n: number) =>
  `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

export const money2 = (n: number) =>
  `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const pct = (n: number | null | undefined) => (n === null || n === undefined ? 'n/a' : `${Math.round(n * 100)}%`);

/** "later today", "tomorrow" or "in 3 days" for a future time. */
export function untilText(at: number, now: number): string {
  const days = Math.ceil((at - now) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'now';
  if (days === 1) return new Date(at).toDateString() === new Date(now).toDateString() ? 'later today' : 'tomorrow';
  return `in ${days} days`;
}
