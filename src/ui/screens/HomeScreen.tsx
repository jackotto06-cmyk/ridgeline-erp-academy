import { Link } from 'react-router-dom';
import { company, courses, lessons, activities, modules, lessonChecks, reviewGroupOf } from '../../content/loader';
import { dueCount, nextDueAt, pickDue } from '../../progress/review';
import type { Course } from '../../content/schema';
import { useCourseProgress } from '../../courses/progress';
import { StatusIcon } from '../components/DocFlow';
import { itemPath, useCurrentModule, useModuleProgress } from '../../progress/unlocks';
import { useProgress } from '../../progress/progressStore';
import { ButtonLink, Card, KpiTile, ProgressBar } from '../components/ui';
import { pct, untilText } from '../components/format';
import preview from '../../assets/hero-preview.webp';

const LOOP = [
  { name: 'Lesson', text: 'A short, plain-language explanation of one ERP concept with real-world examples.' },
  { name: 'Activity', text: 'Apply it inside Ridgeline: make a call, order the steps, or catch the bad invoice.' },
  { name: 'Consequence', text: 'The simulation runs forward and shows what your decisions caused.' },
];

export function HomeScreen() {
  const current = useCurrentModule(modules);
  const { doneCount, total, next } = useModuleProgress(current);
  const lastRun = useProgress((s) => s.runs[0]);
  const nextTitle = next ? (next.kind === 'lesson' ? lessons.get(next.id)?.title : activities.get(next.id)?.title) : null;

  return (
    <div className="space-y-10">
      <section className="relative -mx-4 -mt-8 overflow-hidden border-b border-line px-4 pt-16 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:pt-20">
        <HeroBackdrop />
        <div className="relative mx-auto max-w-3xl text-center">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-lime/25 bg-lime/10 px-3 py-1 text-sm text-lime">
            You just joined {company.name}
          </p>
          <h1 className="text-balance text-4xl font-medium leading-[1.05] text-white sm:text-6xl">Learn ERP by running a company</h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-ink/80">
            {company.tagline} Buy the parts, keep customers happy, pay vendors the right way, and watch every decision
            show up in your KPIs.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {next ? (
              <ButtonLink to={itemPath(next)}>
                {doneCount ? `Continue: ${nextTitle}` : 'Start the first lesson'}
              </ButtonLink>
            ) : (
              <ButtonLink to="/kpis">See your KPIs</ButtonLink>
            )}
            <ButtonLink to="/modules" variant="secondary">All modules</ButtonLink>
          </div>
        </div>
        <div className="relative mx-auto mt-14 max-w-5xl">
          <div className="absolute -inset-x-10 -top-10 bottom-0 rounded-[40px] bg-pine-500/25 blur-3xl" aria-hidden />
          <img
            src={preview}
            alt="The six-week purchasing round: stock, customer orders and the week's results"
            className="relative w-full rounded-t-2xl border border-b-0 border-white/15 shadow-[0_-20px_80px_-20px_rgb(62_207_142/0.45)]"
            width={1440}
            height={900}
          />
        </div>
      </section>

      <StandupCard />

      <section>
        <h2 className="mb-4 text-lg font-medium">How each module works</h2>
        <ol className="grid gap-6 md:grid-cols-3 md:gap-8">
          {LOOP.map((s, i) => (
            <li key={s.name} className="border-t border-line pt-4">
              <div className="mb-1 flex items-baseline gap-2">
                <span className="font-mono text-sm text-muted">0{i + 1}</span>
                <h3 className="font-medium">{s.name}</h3>
              </div>
              <p className="text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <h2 className="text-xl font-medium">Module {current.number}: {current.title}</h2>
          <p className="mt-1 text-muted">{doneCount} of {total} steps done</p>
          <div className="mt-3"><ProgressBar value={doneCount / total} label={`Module ${current.number} progress`} /></div>
        </Card>
        <Card>
          <h2 className="text-xl font-medium">Your last business round</h2>
          {lastRun ? (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <KpiTile label="OTIF" value={pct(lastRun.summary.otif)} />
              <KpiTile label="Score" value={`${lastRun.points}`} />
              <KpiTile label="Lost orders" value={`${lastRun.summary.lostOrders}`} />
            </div>
          ) : (
            <p className="mt-1 text-muted">Finish the six-week purchasing round to see your KPIs here</p>
          )}
        </Card>
      </section>

      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-lime/20 bg-lime/5 p-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-medium">Practice in the Workbench</h2>
          <p className="mt-1 max-w-2xl text-muted">
            Topic courses take about fifteen minutes and run in any order. The hands-on ones put you in Ridgeline's own
            ERP system: launchpad, transaction codes like ME21N and MIGO, value help and document flow.
          </p>
        </div>
        <ButtonLink to="/courses" variant="secondary">Browse courses</ButtonLink>
        <div className="w-full">
          <h3 className="mb-2 text-sm font-medium text-muted">Course badges</h3>
          <ul className="flex flex-wrap gap-2">
            {courses
              .filter((c) => c.status === 'available')
              .map((c) => (
                <li key={c.id}>
                  <CourseBadge course={c} />
                </li>
              ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

const checkExists = (id: string) => lessonChecks.has(id);

/** The spaced-review prompt. Shown only when questions are due, or as a quiet line when the next one is coming. */
function StandupCard() {
  const queue = useProgress((s) => s.review);
  const now = Date.now();
  const due = dueCount(queue, now, checkExists);
  if (!due) {
    const next = nextDueAt(queue, checkExists);
    if (next === null) return null;
    return (
      <p className="-mt-4 text-center text-base text-muted">
        Next stand-up review: {untilText(next, now)}. Questions from your lessons come back on a schedule so they stick.
      </p>
    );
  }
  const picked = pickDue(queue, now, reviewGroupOf);
  const topics = [...new Set(picked.map((id) => lessonChecks.get(id)!.lesson.title))];
  return (
    <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-lime/30 bg-lime/10 p-5" aria-labelledby="standup-title">
      <div className="min-w-0 flex-1">
        <h2 id="standup-title" className="text-xl font-medium">Morning stand-up</h2>
        <p className="mt-1 text-muted">
          {picked.length} quick {picked.length === 1 ? 'question' : 'questions'} from earlier lessons, about a minute.
          <span className="mt-1 block text-sm">{topics.join(' · ')}</span>
        </p>
      </div>
      <ButtonLink to="/review">Start stand-up</ButtonLink>
    </section>
  );
}

/** A course badge: lit once every step of the course is done, outlined until then. */
function CourseBadge({ course }: { course: Course }) {
  const { complete, doneCount, total } = useCourseProgress(course);
  return (
    <Link
      to={`/course/${course.id}`}
      title={complete ? `${course.title}: earned` : `${course.title}: ${doneCount} of ${total} steps done`}
      className={
        complete
          ? 'flex items-center gap-1.5 rounded-full border border-lime/40 bg-lime/15 px-3 py-1 text-sm text-lime'
          : 'flex items-center gap-1.5 rounded-full border border-dashed border-line px-3 py-1 text-sm text-muted hover:border-pine-500/60'
      }
    >
      {complete && <StatusIcon status="done" className="h-4 w-4" />}
      <span>{course.title}</span>
      {!complete && <span className="font-mono text-xs">{doneCount}/{total}</span>}
    </Link>
  );
}

/** A deep pine glow with soft light beams falling from the top. */
function HeroBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,#1f7a5c_0%,#0d3a2d_35%,#07110f_75%)]" />
      <div className="absolute -top-24 left-[12%] h-[560px] w-40 rotate-[18deg] bg-gradient-to-b from-white/20 to-transparent blur-2xl" />
      <div className="absolute -top-24 left-[34%] h-[520px] w-24 rotate-[10deg] bg-gradient-to-b from-lime/20 to-transparent blur-2xl" />
      <div className="absolute -top-24 right-[30%] h-[540px] w-28 -rotate-[10deg] bg-gradient-to-b from-white/15 to-transparent blur-2xl" />
      <div className="absolute -top-24 right-[10%] h-[580px] w-44 -rotate-[18deg] bg-gradient-to-b from-white/20 to-transparent blur-2xl" />
    </div>
  );
}
