// Player progress, saved in localStorage. The version number lets future
// releases migrate old saves instead of wiping them.

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { upgradeState, type RunSummary, type SimState, type WeeklyKpis } from '../engine';
import { afterLesson, afterReview, type ReviewItem } from './review';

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

export type CheckRecord = { best: number; last: number; total: number };
export type LabRecord = { best: number; passed: boolean; attempts: number; lastPlayed: string };
/** A Workbench lab in progress: the simulation plus which apps the student has opened. */
export type LabRun = { state: SimState; opened: string[]; guided: boolean; recorded?: boolean };

type ProgressData = {
  completedLessons: string[];
  activities: Record<string, ActivityRecord>;
  runs: RunRecord[];
  /** Run-the-business games in progress, so a refresh does not lose them. */
  activeRuns: Record<string, SimState>;
  /** Pending "what will you change?" answers, by activity, used up by the next finished attempt. */
  predictions: Record<string, Prediction>;
  /** Course quick checks, keyed "courseId/checkId". */
  checks: Record<string, CheckRecord>;
  labs: Record<string, LabRecord>;
  labRuns: Record<string, LabRun>;
  /** Spaced review of lesson quick checks, by check id. */
  review: Record<string, ReviewItem>;
};

type ProgressActions = {
  completeLesson: (id: string) => void;
  recordActivity: (id: string, points: number, passed: boolean) => void;
  saveRun: (run: RunRecord) => void;
  setActiveRun: (activityId: string, state: SimState | null) => void;
  setPrediction: (activityId: string, prediction: Prediction | null) => void;
  recordCheck: (key: string, correct: number, total: number) => void;
  recordLab: (id: string, points: number, passed: boolean) => void;
  setLabRun: (id: string, run: LabRun | null) => void;
  /** Record a lesson quick-check answer (`from: 'lesson'`) or a stand-up answer (`from: 'review'`). */
  recordReview: (checkId: string, correct: boolean, from: 'lesson' | 'review', now?: number) => void;
  resetProgress: () => void;
};

const EMPTY: ProgressData = {
  completedLessons: [],
  activities: {},
  runs: [],
  activeRuns: {},
  predictions: {},
  checks: {},
  labs: {},
  labRuns: {},
  review: {},
};
// v2: added `predictions` (and optional `prediction` on runs).
// v3: added topic courses: `checks`, `labs` and `labRuns`.
// v4: order-to-cash. Saved simulations gain deliveries, billing documents, claims,
//     stock movements and stock types; old runs get zeroed audit tallies.
// v5: planning and master data. Saved simulations gain planned orders and MRP runs
//     (upgradeState adds them); nothing else changes shape.
// `review` (spaced review of lesson checks) was added without a version bump:
// older saves simply start with it empty, via EMPTY below and in migrateProgress.
export const PROGRESS_VERSION = 5;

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
      recordCheck: (key, correct, total) =>
        set((s) => ({
          checks: { ...s.checks, [key]: { best: Math.max(s.checks[key]?.best ?? 0, correct), last: correct, total } },
        })),
      recordLab: (id, points, passed) =>
        set((s) => {
          const prev = s.labs[id];
          return {
            labs: {
              ...s.labs,
              [id]: {
                best: Math.max(prev?.best ?? 0, points),
                passed: (prev?.passed ?? false) || passed,
                attempts: (prev?.attempts ?? 0) + 1,
                lastPlayed: new Date().toISOString(),
              },
            },
          };
        }),
      setLabRun: (id, run) =>
        set((s) => {
          const labRuns = { ...s.labRuns };
          if (run) labRuns[id] = run;
          else delete labRuns[id];
          return { labRuns };
        }),
      recordReview: (checkId, correct, from, now = Date.now()) =>
        set((s) => ({
          review: {
            ...s.review,
            [checkId]: (from === 'lesson' ? afterLesson : afterReview)(s.review[checkId], correct, now),
          },
        })),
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

const ZERO_O2C_AUDIT = { creditsWithoutProof: 0, validClaimsRejected: 0 };

/** Upgrade a save from any earlier version. Exported for tests. */
export function migrateProgress(persisted: unknown): ProgressData {
  const old = (persisted ?? {}) as Partial<ProgressData>;
  return {
    ...EMPTY,
    ...old,
    predictions: old.predictions ?? {},
    checks: old.checks ?? {},
    labs: old.labs ?? {},
    review: old.review ?? {},
    labRuns: Object.fromEntries(Object.entries(old.labRuns ?? {}).map(([k, run]) => [k, { ...run, state: upgradeState(run.state) }])),
    activeRuns: Object.fromEntries(Object.entries(old.activeRuns ?? {}).map(([k, st]) => [k, upgradeState(st)])),
    runs: (old.runs ?? []).map((r) => ({ ...r, audit: { ...ZERO_O2C_AUDIT, ...(r.audit as Partial<SimState['audit']>) } as SimState['audit'] })),
  };
}
