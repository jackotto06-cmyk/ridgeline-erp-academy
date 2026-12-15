import { describe, expect, it } from 'vitest';
import { migrateProgress } from './progressStore';
import { afterLesson, afterReview, DAY_MS, dueCount, isNumericCorrect, nextDueAt, parseNumber, pickDue, type ReviewItem } from './review';

const NOW = Date.UTC(2026, 11, 15);
const item = (dueInDays: number, box = 0): ReviewItem => ({ box, dueAt: NOW + dueInDays * DAY_MS, reviews: 0, lapses: 0 });

describe('Leitner schedule', () => {
  it('a question from a lesson comes back after a day', () => {
    expect(afterLesson(undefined, true, NOW)).toEqual({ box: 0, dueAt: NOW + DAY_MS, reviews: 0, lapses: 0 });
    expect(afterLesson(undefined, false, NOW).dueAt).toBe(NOW + DAY_MS);
  });

  it('retaking a lesson keeps the schedule unless the answer is wrong', () => {
    const prev = item(5, 2);
    expect(afterLesson(prev, true, NOW)).toBe(prev);
    expect(afterLesson(prev, false, NOW)).toMatchObject({ box: 0, dueAt: NOW + DAY_MS });
  });

  it('right answers walk up 1 → 3 → 7 → 21 days and stay at 21', () => {
    let r = afterLesson(undefined, true, NOW);
    const gaps: number[] = [];
    for (let i = 0; i < 5; i++) {
      r = afterReview(r, true, NOW);
      gaps.push((r.dueAt - NOW) / DAY_MS);
    }
    expect(gaps).toEqual([3, 7, 21, 21, 21]);
    expect(r.reviews).toBe(5);
  });

  it('a miss resets to one day and counts a lapse', () => {
    const r = afterReview(item(0, 3), false, NOW);
    expect(r).toMatchObject({ box: 0, dueAt: NOW + DAY_MS, reviews: 1, lapses: 1 });
  });
});

describe('picking a stand-up', () => {
  const group = (id: string) => id.split('-')[0];

  it('takes only due questions, most overdue first', () => {
    const q = { 'a-1': item(-1), 'a-2': item(-3), 'a-3': item(2) };
    expect(pickDue(q, NOW, group)).toEqual(['a-2', 'a-1']);
  });

  it('mixes modules instead of drilling one', () => {
    const q = { 'a-1': item(-5), 'a-2': item(-4), 'a-3': item(-3), 'b-1': item(-1), 'c-1': item(0) };
    expect(pickDue(q, NOW, group)).toEqual(['a-1', 'b-1', 'c-1']);
    expect(pickDue(q, NOW, group, 5)).toEqual(['a-1', 'b-1', 'c-1', 'a-2', 'a-3']);
  });

  it('skips questions that no longer exist in the content', () => {
    const q = { 'a-1': item(-1), 'gone-1': item(-9) };
    const exists = (id: string) => id !== 'gone-1';
    expect(pickDue(q, NOW, (id) => (exists(id) ? group(id) : undefined))).toEqual(['a-1']);
    expect(dueCount(q, NOW, exists)).toBe(1);
    expect(nextDueAt({ ...q, 'a-9': item(4) }, exists)).toBe(NOW - DAY_MS);
    expect(nextDueAt({}, exists)).toBeNull();
  });
});

describe('numeric answers', () => {
  it('accepts money and percent formats', () => {
    expect(parseNumber('$5,520')).toBe(5520);
    expect(parseNumber(' 80 % ')).toBe(80);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('Week 7')).toBe(7);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('grades within the tolerance', () => {
    expect(isNumericCorrect('91.7', 91.7, 0.5)).toBe(true);
    expect(isNumericCorrect('92', 91.7, 0.5)).toBe(true);
    expect(isNumericCorrect('92.3', 91.7, 0.5)).toBe(false);
    expect(isNumericCorrect('46', 46, 0)).toBe(true);
    expect(isNumericCorrect('45', 46, 0)).toBe(false);
  });
});

describe('saved progress', () => {
  it('older saves start with an empty review queue and keep the rest', () => {
    const migrated = migrateProgress({ completedLessons: ['p2p-need-to-po'] });
    expect(migrated.review).toEqual({});
    expect(migrated.completedLessons).toEqual(['p2p-need-to-po']);
  });
});
