import type { ModuleDef } from '../content/schema';
import { useProgress } from './progressStore';

type SequenceItem = ModuleDef['sequence'][number];

export function isItemDone(item: SequenceItem, completedLessons: string[], activities: Record<string, unknown>): boolean {
  return item.kind === 'lesson' ? completedLessons.includes(item.id) : item.id in activities;
}

/** Items unlock in order: the first is open, each next one opens when the previous is done. */
export function useModuleProgress(module: ModuleDef) {
  const completedLessons = useProgress((s) => s.completedLessons);
  const activities = useProgress((s) => s.activities);
  const items = module.sequence.map((item, i) => {
    const done = isItemDone(item, completedLessons, activities);
    const unlocked = module.status === 'available' && (i === 0 || isItemDone(module.sequence[i - 1], completedLessons, activities));
    return { ...item, done, unlocked };
  });
  const doneCount = items.filter((i) => i.done).length;
  const next = items.find((i) => !i.done && i.unlocked) ?? null;
  return { items, doneCount, total: items.length, next };
}

export function itemPath(item: SequenceItem): string {
  return item.kind === 'lesson' ? `/lesson/${item.id}` : `/activity/${item.id}`;
}

/** The next item after this one in its module, if any. */
export function nextItemAfter(module: ModuleDef | undefined, id: string): SequenceItem | null {
  if (!module) return null;
  const i = module.sequence.findIndex((s) => s.id === id);
  return i >= 0 && i < module.sequence.length - 1 ? module.sequence[i + 1] : null;
}

/**
 * The module to continue: the first released module with steps left, or the last
 * released module once all are finished.
 */
export function useCurrentModule(all: ModuleDef[]): ModuleDef {
  const completedLessons = useProgress((s) => s.completedLessons);
  const activities = useProgress((s) => s.activities);
  const open = all.filter((m) => m.status === 'available' && m.sequence.length);
  return (
    open.find((m) => m.sequence.some((item) => !isItemDone(item, completedLessons, activities))) ??
    open[open.length - 1] ??
    all[0]
  );
}
