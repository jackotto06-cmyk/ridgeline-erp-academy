// Player progress, saved in localStorage. The version number lets future
// releases migrate old saves instead of wiping them.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { RunSummary, SimState, WeeklyKpis } from '../engine';

export type ActivityRecord = {
  best: number;
  last: number;
  attempts: number;
  passed: boolean;
  lastPlayed: string;
};

export type RunRecord = {
  activityId: string;
  finishedAt: string;
  points: number;
  summary: RunSummary;
  kpiHistory: WeeklyKpis[];
  audit: SimState['audit'];
};

type ProgressData = {
  completedLessons: string[];
  activities: Record<string, ActivityRecord>;
  runs: RunRecord[];
  /** Run-the-business games in progress, so a refresh does not lose them. */
  activeRuns: Record<string, SimState>;
};

type ProgressActions = {
  completeLesson: (id: string) => void;
  recordActivity: (id: string, points: number, passed: boolean) => void;
  saveRun: (run: RunRecord) => void;
  setActiveRun: (activityId: string, state: SimState | null) => void;
  resetProgress: () => void;
};

const EMPTY: ProgressData = { completedLessons: [], activities: {}, runs: [], activeRuns: {} };
export const PROGRESS_VERSION = 1;

export const useProgress = create<ProgressData & ProgressActions>()(
  persist(
    (set) => ({
      ...EMPTY,
      completeLesson: (id) =>
        set((s) => (s.completedLessons.includes(id) ? s : { completedLessons: [...s.completedLessons, id] })),
      recordActivity: (id, points, passed) =>
        set((s) => {
          const prev = s.activities[id];
          return {
            activities: {
              ...s.activities,
              [id]: {
                best: Math.max(prev?.best ?? 0, points),
                last: points,
                attempts: (prev?.attempts ?? 0) + 1,
                passed: (prev?.passed ?? false) || passed,
                lastPlayed: new Date().toISOString(),
              },
            },
          };
        }),
      saveRun: (run) => set((s) => ({ runs: [run, ...s.runs].slice(0, 10) })),
      setActiveRun: (activityId, state) =>
        set((s) => {
          const activeRuns = { ...s.activeRuns };
          if (state) activeRuns[activityId] = state;
          else delete activeRuns[activityId];
          return { activeRuns };
        }),
      resetProgress: () => set({ ...EMPTY }),
    }),
    {
      name: 'erp-sim-progress',
      version: PROGRESS_VERSION,
      storage: createJSONStorage(() => localStorage),
      // Future versions: transform older saves here instead of discarding them.
      migrate: (persisted) => ({ ...EMPTY, ...(persisted as Partial<ProgressData>) }),
    },
  ),
);
