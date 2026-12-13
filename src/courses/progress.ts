import { activities, labs, lessons } from '../content/loader';
import type { Course, CourseStep } from '../content/schema';
import { useProgress } from '../progress/progressStore';

export type CourseStepView = {
  key: string;
  step: CourseStep;
  kindLabel: string;
  title: string;
  path: string;
  done: boolean;
  /** Short result such as "3/3" or "85 pts". */
  result?: string;
};

type Progress = Pick<ReturnType<typeof useProgress.getState>, 'completedLessons' | 'activities' | 'checks' | 'labs'>;

export function checkKey(courseId: string, checkId: string) {
  return `${courseId}/${checkId}`;
}

export function describeStep(course: Course, step: CourseStep, p: Progress): CourseStepView {
  const q = `?course=${course.id}`;
  switch (step.type) {
    case 'lesson':
      return {
        key: `lesson:${step.lessonId}`,
        step,
        kindLabel: 'Lesson',
        title: lessons.get(step.lessonId)?.title ?? step.lessonId,
        path: `/lesson/${step.lessonId}${q}`,
        done: p.completedLessons.includes(step.lessonId),
      };
    case 'activity': {
      const rec = p.activities[step.activityId];
      return {
        key: `activity:${step.activityId}`,
        step,
        kindLabel: 'Activity',
        title: activities.get(step.activityId)?.title ?? step.activityId,
        path: `/activity/${step.activityId}${q}`,
        done: !!rec?.passed,
        result: rec ? `${rec.best} pts` : undefined,
      };
    }
    case 'check': {
      const rec = p.checks[checkKey(course.id, step.id)];
      return {
        key: `check:${step.id}`,
        step,
        kindLabel: 'Quick check',
        title: step.title,
        path: `/course/${course.id}/check/${step.id}`,
        done: !!rec,
        result: rec ? `${rec.best}/${rec.total}` : undefined,
      };
    }
    case 'lab': {
      const rec = p.labs[step.labId];
      return {
        key: `lab:${step.labId}`,
        step,
        kindLabel: 'Workbench lab',
        title: labs.get(step.labId)?.title ?? step.labId,
        path: `/course/${course.id}/lab/${step.labId}`,
        done: !!rec?.passed,
        result: rec ? `${rec.best} pts` : undefined,
      };
    }
  }
}

export function useCourseProgress(course: Course) {
  const completedLessons = useProgress((s) => s.completedLessons);
  const acts = useProgress((s) => s.activities);
  const checks = useProgress((s) => s.checks);
  const labRecs = useProgress((s) => s.labs);
  const steps = course.steps.map((st) => describeStep(course, st, { completedLessons, activities: acts, checks, labs: labRecs }));
  const doneCount = steps.filter((s) => s.done).length;
  return {
    steps,
    doneCount,
    total: steps.length,
    complete: steps.length > 0 && doneCount === steps.length,
    next: steps.find((s) => !s.done) ?? null,
  };
}
