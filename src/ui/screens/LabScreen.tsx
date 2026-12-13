import { useCallback, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCourse, getScenario, labs, lessons, masterData } from '../../content/loader';
import type { ScenarioSpec, SimState } from '../../engine';
import { createLabState, evaluateLab } from '../../courses/lab';
import { useProgress, type LabRun } from '../../progress/progressStore';
import { Workbench } from '../workbench/Workbench';
import type { AppId } from '../workbench/apps';
import { NotFoundScreen } from './NotFoundScreen';

export function LabScreen() {
  const { courseId = '', labId = '' } = useParams();
  const course = getCourse(courseId);
  const lab = labs.get(labId);
  if (!course || !lab || !course.steps.some((s) => s.type === 'lab' && s.labId === lab.id)) return <NotFoundScreen />;
  return <Lab key={lab.id} courseId={course.id} courseTitle={course.title} labId={lab.id} />;
}

function freshRun(labId: string): LabRun {
  const lab = labs.get(labId)!;
  return { state: createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData), opened: [], guided: true };
}

function Lab({ courseId, courseTitle, labId }: { courseId: string; courseTitle: string; labId: string }) {
  const lab = labs.get(labId)!;
  const saved = useProgress((s) => s.labRuns[labId]);
  const setLabRun = useProgress((s) => s.setLabRun);
  const recordLab = useProgress((s) => s.recordLab);
  const record = useProgress((s) => s.labs[labId]);
  const run = saved ?? freshRun(labId);

  useEffect(() => {
    if (!saved) setLabRun(labId, run);
  }, [saved, labId, run, setLabRun]);

  const update = useCallback(
    (patch: Partial<LabRun>) => {
      const cur = useProgress.getState().labRuns[labId] ?? run;
      setLabRun(labId, { ...cur, ...patch });
    },
    [labId, run, setLabRun],
  );
  const onChange = useCallback((state: SimState) => update({ state }), [update]);
  const onOpenApp = useCallback(
    (app: AppId) => {
      const cur = useProgress.getState().labRuns[labId] ?? run;
      if (!cur.opened.includes(app)) setLabRun(labId, { ...cur, opened: [...cur.opened, app] });
    },
    [labId, run, setLabRun],
  );

  const result = evaluateLab(lab, run.state, run.opened);
  const current = lab.tasks.find((t) => !result.done[t.id]);

  // Record the score once, when the last task is done.
  useEffect(() => {
    if (result.complete && !run.recorded) {
      recordLab(labId, result.points, result.passed);
      update({ recorded: true });
    }
  }, [result.complete, result.points, result.passed, run.recorded, labId, recordLab, update]);

  const restart = () => setLabRun(labId, { ...freshRun(labId), guided: run.guided });
  const debriefLesson = lab.debrief ? lessons.get(lab.debrief.lessonId) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm text-muted">
        <Link to={`/course/${courseId}`} className="text-pine-700 hover:underline">{courseTitle}</Link>
        <span aria-hidden>/</span>
        <span className="text-ink">Workbench lab: {lab.title}</span>
        {record && <span>Best {record.best} pts</span>}
      </div>
      <div className="grid min-h-0 flex-1 border-t border-line lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="order-2 h-[calc(100vh-7.5rem)] min-h-[560px] lg:order-1">
          <Workbench state={run.state} onChange={onChange} onOpenApp={onOpenApp} />
        </div>
        <aside className="order-1 border-l border-line bg-[#0f2a24] p-5 lg:order-2 lg:h-[calc(100vh-7.5rem)] lg:overflow-auto" aria-label="Lab tasks">
          <div className="text-sm font-medium text-lime">Your task</div>
          <h1 className="mt-1 font-display text-xl font-medium leading-snug">{lab.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink/75">{lab.briefing}</p>

          <div className="mt-4 flex rounded-lg bg-white/5 p-1" role="group" aria-label="Lab mode">
            {[true, false].map((g) => (
              <button
                key={String(g)}
                type="button"
                aria-pressed={run.guided === g}
                onClick={() => update({ guided: g })}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium ${run.guided === g ? 'bg-lime text-on-lime' : 'text-muted hover:text-ink'}`}
              >
                {g ? 'Guided' : 'Case (no hints)'}
              </button>
            ))}
          </div>

          <ol className="mt-4">
            {lab.tasks.map((t) => {
              const done = result.done[t.id];
              const isCurrent = t === current;
              return (
                <li key={t.id} className="flex gap-3 border-t border-white/10 py-3">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold ${done ? 'border-lime bg-lime text-on-lime' : isCurrent ? 'border-lime' : 'border-white/25'}`}
                    aria-hidden
                  >
                    {done ? '✓' : ''}
                  </span>
                  <div className="min-w-0">
                    <div className={done ? 'text-muted line-through' : isCurrent ? 'text-ink' : 'text-ink/70'}>
                      <span className="sr-only">{done ? 'Done: ' : 'To do: '}</span>
                      {t.text}
                    </div>
                    {isCurrent && run.guided && <div className="mt-1 text-sm text-lime/90">{t.hint}</div>}
                  </div>
                </li>
              );
            })}
          </ol>

          {result.penalties.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-[#ff8a75]">
              {result.penalties.map((p) => (
                <li key={p.text}>−{p.points * p.count} pts: {p.text}</li>
              ))}
              {!result.complete && <li className="text-muted">Start the lab over to try for full points.</li>}
            </ul>
          )}

          {result.complete && (
            <div className="mt-4 rounded-xl border border-lime/30 bg-lime/10 p-4">
              <div className="font-display text-2xl font-medium">
                {result.points} <span className="text-base text-muted">/ 100</span>
              </div>
              <div className="font-medium">{result.passed ? 'Lab passed.' : `Not yet. You need ${lab.passAt} to pass.`}</div>
              {lab.debrief && <p className="mt-2 text-base text-ink/85">{lab.debrief.text}</p>}
              {debriefLesson && lab.debrief && (
                <Link className="mt-2 inline-block text-sm text-pine-700 underline" to={`/lesson/${debriefLesson.id}?screen=${lab.debrief.screen + 1}&course=${courseId}`}>
                  Review: {debriefLesson.title}
                </Link>
              )}
              <div className="mt-3">
                <Link to={`/course/${courseId}`} className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 font-medium text-paper hover:bg-white">
                  Back to course
                </Link>
              </div>
            </div>
          )}

          <button type="button" onClick={restart} className="mt-4 text-sm text-muted underline hover:text-ink">
            Start the lab over
          </button>
          <p className="mt-6 text-xs leading-relaxed text-muted">
            Grey codes are the Workbench's own. Blue tags name the matching SAP transaction, and the command field accepts
            those too. Ridgeline is not affiliated with SAP SE; SAP is a trademark of SAP SE.
          </p>
        </aside>
      </div>
    </div>
  );
}
