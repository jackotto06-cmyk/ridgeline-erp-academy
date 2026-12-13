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

/** What the player said they would change before retrying, so the next result can show if it worked. */
export type Prediction = {
  /** A debrief fix id (see engine FixKind) or 'other'. */
  change: string;
  /** The text the player saw when choosing. */
  label: string;
  /** Score of the attempt the player was reacting to. */
  fromPoints: number;
  madeAt: string;
};

export type RunRecord = {
  activityId: string;
  finishedAt: string;
  points: number;
  /** The prediction made before this attempt, if any. */
  prediction?: Prediction;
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
  /** Pending "what will you change?" answers, by activity, used up by the next finished attempt. */
  predictions: Record<string, Prediction>;
};

type ProgressActions = {
  completeLesson: (id: string) => void;
  recordActivity: (id: string, points: number, passed: boolean) => void;
  saveRun: (run: RunRecord) => void;
  setActiveRun: (activityId: string, state: SimState | null) => void;
  setPrediction: (activityId: string, prediction: Prediction | null) => void;
  resetProgress: () => void;
};

const EMPTY: ProgressData = { completedLessons: [], activities: {}, runs: [], activeRuns: {}, predictions: {} };
// v2: added `predictions` (and optional `prediction` on runs).
export const PROGRESS_VERSION = 2;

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
      setPrediction: (activityId, prediction) =>
        set((s) => {
          const predictions = { ...s.predictions };
          if (prediction) predictions[activityId] = prediction;
          else delete predictions[activityId];
          return { predictions };
        }),
      resetProgress: () => set({ ...EMPTY }),
    }),
    {
      name: 'erp-sim-progress',
      version: PROGRESS_VERSION,
      storage: createJSONStorage(() => localStorage),
      // Older saves keep everything; fields added since then start empty.
      migrate: (persisted) => migrateProgress(persisted),
    },
  ),
);

/** Upgrade a save from any earlier version. Exported for tests. */
export function migrateProgress(persisted: unknown): ProgressData {
  const old = (persisted ?? {}) as Partial<ProgressData>;
  return { ...EMPTY, ...old, predictions: old.predictions ?? {} };
}
