import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { activities, getCourse, lessons, moduleOf } from '../../content/loader';
import { useProgress } from '../../progress/progressStore';
import { itemPath, nextItemAfter } from '../../progress/unlocks';
import { Badge, Button } from '../components/ui';
import { ProcessOrder } from '../activities/ProcessOrder';
import { ScenarioDecision } from '../activities/ScenarioDecision';
import { ExceptionHunt } from '../activities/ExceptionHunt';
import { RunTheBusiness } from '../activities/RunTheBusiness';
import { RecordAudit } from '../activities/RecordAudit';
import { NotFoundScreen } from './NotFoundScreen';
import { Link } from 'react-router-dom';

export type ActivityDone = (points: number) => void;

export function ActivityScreen() {
  const { activityId = '' } = useParams();
  const activity = activities.get(activityId);
  const record = useProgress((s) => s.activities[activityId]);
  const recordActivity = useProgress((s) => s.recordActivity);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  if (!activity) return <NotFoundScreen />;

  const module = moduleOf(activity.id);
  // Opened from a topic course: continue back to the course.
  const course = getCourse(params.get('course') ?? '');
  const next = course ? null : nextItemAfter(module, activity.id);
  const onDone: ActivityDone = (points) => recordActivity(activity.id, points, points >= activity.scoring.passAt);
  const goNext = () => navigate(course ? `/course/${course.id}` : next ? itemPath(next) : '/kpis');

  const props = { onDone, onContinue: goNext, continueLabel: course ? 'Back to course' : next ? 'Continue' : 'See my KPIs' };

  return (
    <div>
      <div className="mb-6">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>{course ? `Course · ${course.title}` : `Module ${module?.number} · ${module?.title}`}</span>
          <span aria-hidden>·</span>
          <span>Pass at {activity.scoring.passAt} of {activity.scoring.maxPoints}</span>
          {record && <Badge tone={record.passed ? 'good' : 'warning'}>Best {record.best}</Badge>}
        </div>
        <h1 className="text-3xl font-medium leading-tight sm:text-4xl">{activity.title}</h1>
        <p className="mt-2 max-w-3xl text-muted">{activity.intro}</p>
        {activity.lessonIds.length > 0 && (
          <p className="mt-2 text-sm text-muted">
            Review:{' '}
            {activity.lessonIds.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <Link className="text-pine-700 underline" to={`/lesson/${id}`}>{lessons.get(id)?.title}</Link>
              </span>
            ))}
          </p>
        )}
      </div>
      {activity.type === 'process-order' && <ProcessOrder key={activity.id} activity={activity} {...props} />}
      {activity.type === 'scenario-decision' && <ScenarioDecision key={activity.id} activity={activity} {...props} />}
      {activity.type === 'exception-hunt' && <ExceptionHunt key={activity.id} activity={activity} {...props} />}
      {activity.type === 'run-the-business' && <RunTheBusiness key={activity.id} activity={activity} {...props} />}
      {activity.type === 'record-audit' && <RecordAudit key={activity.id} activity={activity} {...props} />}
    </div>
  );
}

export type ActivityProps<T> = {
  activity: T;
  onDone: ActivityDone;
  onContinue: () => void;
  continueLabel: string;
};

/** Shared result banner shown at the end of every activity. */
export function ResultBanner({ points, max, passAt, onRetry, onContinue, continueLabel }: {
  points: number; max: number; passAt: number; onRetry: () => void; onContinue: () => void; continueLabel: string;
}) {
  const passed = points >= passAt;
  return (
    <div className={`flex flex-wrap items-center gap-4 rounded-xl border p-5 ${passed ? 'border-good/30 bg-good-50' : 'border-amber/30 bg-amber-50'}`}>
      <div className="min-w-0 flex-1">
        <div className="font-display text-3xl font-medium">{points} <span className="text-lg text-muted">/ {max}</span></div>
        <div className="font-medium">{passed ? 'Passed. Nice work.' : `Not yet. You need ${passAt} to pass.`}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onRetry}>Try again</Button>
        <Button onClick={onContinue}>{continueLabel}</Button>
      </div>
    </div>
  );
}
