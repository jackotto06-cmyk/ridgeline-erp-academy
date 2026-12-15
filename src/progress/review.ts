// Spaced review of lesson quick checks: a small Leitner schedule.
// A question answered in a lesson comes back after a day. Each right answer in
// review moves it to a longer gap (1 → 3 → 7 → 21 days); a miss sends it back
// to one day. Pure functions, so the schedule is easy to test; the store and
// the UI pass in the current time.

export const INTERVAL_DAYS = [1, 3, 7, 21] as const;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** Questions in one stand-up. */
export const STANDUP_SIZE = 3;

export type ReviewItem = {
  /** Leitner box, 0 to INTERVAL_DAYS.length - 1. */
  box: number;
  /** When the question is next due (ms since epoch). */
  dueAt: number;
  /** Times answered in review (not counting the lesson). */
  reviews: number;
  /** Times missed in review. */
  lapses: number;
};

const due = (box: number, now: number) => now + INTERVAL_DAYS[box] * DAY_MS;

/**
 * A question answered at the end of a lesson. First time: it joins the queue,
 * due in a day. Retaking the lesson leaves the schedule alone unless the
 * answer was wrong, which starts it over.
 */
export function afterLesson(prev: ReviewItem | undefined, correct: boolean, now: number): ReviewItem {
  if (prev && correct) return prev;
  return { box: 0, dueAt: due(0, now), reviews: prev?.reviews ?? 0, lapses: prev?.lapses ?? 0 };
}

/** A question answered in a stand-up review. */
export function afterReview(prev: ReviewItem | undefined, correct: boolean, now: number): ReviewItem {
  const base = prev ?? { box: 0, dueAt: now, reviews: 0, lapses: 0 };
  const box = correct ? Math.min(base.box + 1, INTERVAL_DAYS.length - 1) : 0;
  return { box, dueAt: due(box, now), reviews: base.reviews + 1, lapses: base.lapses + (correct ? 0 : 1) };
}

/**
 * Pick up to `n` due questions: the most overdue first, but alternating
 * between groups (modules) so a stand-up mixes topics instead of drilling one.
 * Ids for which `groupOf` returns undefined (e.g. a question that was removed
 * from the content) are skipped.
 */
export function pickDue(
  queue: Record<string, ReviewItem>,
  now: number,
  groupOf: (id: string) => string | undefined,
  n = STANDUP_SIZE,
): string[] {
  const ready = Object.entries(queue)
    .filter(([id, item]) => item.dueAt <= now && groupOf(id) !== undefined)
    .sort(([a, x], [b, y]) => x.dueAt - y.dueAt || x.box - y.box || a.localeCompare(b));

  // Round-robin across groups, keeping each group's most overdue first.
  const groups = new Map<string, string[]>();
  for (const [id] of ready) {
    const g = groupOf(id)!;
    groups.set(g, [...(groups.get(g) ?? []), id]);
  }
  const picked: string[] = [];
  const lists = [...groups.values()];
  for (let round = 0; picked.length < n && lists.some((l) => l.length > round); round++) {
    for (const l of lists) if (l[round] !== undefined && picked.length < n) picked.push(l[round]);
  }
  return picked;
}

/** How many questions are due now. */
export function dueCount(queue: Record<string, ReviewItem>, now: number, exists: (id: string) => boolean): number {
  return Object.entries(queue).filter(([id, item]) => item.dueAt <= now && exists(id)).length;
}

/** When the next question comes due, or null if the queue is empty. */
export function nextDueAt(queue: Record<string, ReviewItem>, exists: (id: string) => boolean): number | null {
  const times = Object.entries(queue).filter(([id]) => exists(id)).map(([, i]) => i.dueAt);
  return times.length ? Math.min(...times) : null;
}

/** Read a typed number. Accepts "$5,520", "80%", " 46 " and "week 7". */
export function parseNumber(input: string): number | null {
  const cleaned = input.replace(/[a-z$,%\s]/gi, '');
  if (!cleaned || !/^-?\d*\.?\d+$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function isNumericCorrect(input: string, answer: number, tolerance: number): boolean {
  const v = parseNumber(input);
  return v !== null && Math.abs(v - answer) <= tolerance + 1e-9;
}
