// Loads and validates every content file. Adding content = adding a JSON file
// and listing it in its module's `sequence`.

import { z } from 'zod';
import type { MasterData } from '../engine';
import {
  activitySchema,
  courseSchema,
  labSchema,
  lessonSchema,
  moduleSchema,
  scenarioSchema,
  type Activity,
  type Course,
  type Lab,
  type Lesson,
  type ModuleDef,
  type Scenario,
} from './schema';
import masterJson from './company/master.json';

type JsonModule = { default: unknown };

const moduleFiles = import.meta.glob<JsonModule>('./modules/*/module.json', { eager: true });
// Courses keep their own lessons and scenarios next to their labs; they share one id space with the modules'.
const lessonFiles = import.meta.glob<JsonModule>(['./modules/*/lessons/*.json', './courses/*/lessons/*.json'], { eager: true });
const activityFiles = import.meta.glob<JsonModule>('./modules/*/activities/*.json', { eager: true });
const scenarioFiles = import.meta.glob<JsonModule>(['./modules/*/scenarios/*.json', './courses/*/scenarios/*.json'], { eager: true });
const courseFiles = import.meta.glob<JsonModule>('./courses/*/course.json', { eager: true });
const labFiles = import.meta.glob<JsonModule>('./courses/*/labs/*.json', { eager: true });

function parseAll<T>(files: Record<string, JsonModule>, schema: z.ZodType<T>, kind: string): Map<string, T & { id: string }> {
  const out = new Map<string, T & { id: string }>();
  for (const [path, mod] of Object.entries(files)) {
    const result = schema.safeParse(mod.default);
    if (!result.success) {
      throw new Error(`Invalid ${kind} file ${path}:\n${z.prettifyError(result.error)}`);
    }
    const value = result.data as T & { id: string };
    if (out.has(value.id)) throw new Error(`Duplicate ${kind} id "${value.id}" in ${path}`);
    out.set(value.id, value);
  }
  return out;
}

export const company = (masterJson as { company: { name: string; tagline: string } }).company;
export const masterData = masterJson as unknown as MasterData;

export const modules: ModuleDef[] = [...parseAll(moduleFiles, moduleSchema, 'module').values()].sort(
  (a, b) => a.number - b.number,
);
export const lessons = parseAll<Lesson>(lessonFiles, lessonSchema, 'lesson');
export const activities = parseAll<Activity>(activityFiles, activitySchema, 'activity');
export const scenarios = parseAll<Scenario>(scenarioFiles, scenarioSchema, 'scenario');
export const courses: Course[] = [...parseAll<Course>(courseFiles, courseSchema, 'course').values()].sort(
  (a, b) => a.order - b.order || a.title.localeCompare(b.title),
);
export const labs = parseAll<Lab>(labFiles, labSchema, 'lab');

/** Every lesson quick check by id, with the lesson and module it belongs to. Used by the spaced review. */
export const lessonChecks = new Map(
  [...lessons.values()].flatMap((lesson) =>
    lesson.checks.map((check) => [check.id, { check, lesson, module: moduleOf(lesson.id) }] as const),
  ),
);

/** The review group of a check (its module, so a stand-up can mix modules), or undefined if the check no longer exists. */
export function reviewGroupOf(checkId: string): string | undefined {
  const found = lessonChecks.get(checkId);
  return found ? (found.module?.id ?? found.lesson.id) : undefined;
}

export function getCourse(id: string): Course | undefined {
  return courses.find((c) => c.id === id);
}

export function getModule(id: string): ModuleDef | undefined {
  return modules.find((m) => m.id === id);
}

export function getScenario(id: string): Scenario {
  const s = scenarios.get(id);
  if (!s) throw new Error(`Unknown scenario ${id}`);
  return s;
}

/** The module a lesson or activity belongs to. */
export function moduleOf(itemId: string): ModuleDef | undefined {
  return modules.find((m) => m.sequence.some((s) => s.id === itemId));
}

/** Materials that exist only in one scenario. */
/** Materials a lab adds: the scenario's extra materials, and any the student is asked to create. */
function labMaterials(lab: Lab): Set<string> {
  return new Set([
    ...(scenarios.get(lab.scenarioId)?.extraMaterials ?? []).map((m) => m.id),
    ...lab.tasks.flatMap((t) => (t.done.kind === 'material' ? [t.done.materialId] : [])),
  ]);
}

/** Check that every id a file points at exists. Returns a list of problems. */
export function crossCheck(): string[] {
  const problems: string[] = [];
  const materialIds = new Set(masterData.materials.map((m) => m.id));
  const vendorIds = new Set(masterData.vendors.map((v) => v.id));
  const customerIds = new Set(masterData.customers.map((c) => c.id));

  for (const m of modules) {
    for (const item of m.sequence) {
      const exists = item.kind === 'lesson' ? lessons.has(item.id) : activities.has(item.id);
      if (!exists) problems.push(`Module ${m.id} lists missing ${item.kind} "${item.id}"`);
    }
  }
  const checkLessonLink = (where: string, lessonId: string, screen: number) => {
    const lesson = lessons.get(lessonId);
    if (!lesson) problems.push(`${where} references missing lesson ${lessonId}`);
    else if (screen >= lesson.screens.length) problems.push(`${where}: lesson ${lessonId} has no screen ${screen}`);
  };
  const checkIds = new Map<string, string>();
  for (const l of lessons.values()) {
    for (const c of [...(l.predict ? [l.predict] : []), ...l.checks]) {
      const where = `Lesson ${l.id} check ${c.id}`;
      const other = checkIds.get(c.id);
      if (other) problems.push(`${where}: id is also used in lesson ${other}`);
      checkIds.set(c.id, l.id);
      if (c.screen >= l.screens.length) problems.push(`${where}: lesson has no screen ${c.screen}`);
      if (c.kind === 'choice' && c.answer >= c.options.length) problems.push(`${where}: answer is out of range`);
    }
    l.screens.forEach((sc, i) => {
      const kinds = new Set(sc.diagram?.steps.map((st) => st.kind));
      for (const h of sc.diagram?.highlight ?? []) {
        if (!kinds.has(h)) problems.push(`Lesson ${l.id} screen ${i}: highlights "${h}" which is not in the diagram`);
      }
    });
  }
  for (const a of activities.values()) {
    if (a.type === 'run-the-business') {
      for (const t of a.debrief?.tips ?? []) checkLessonLink(`Activity ${a.id} debrief tip`, t.lessonId, t.screen);
    }
    if (a.type === 'scenario-decision' && a.debrief) checkLessonLink(`Activity ${a.id} debrief`, a.debrief.lessonId, a.debrief.screen);
    for (const l of a.lessonIds) if (!lessons.has(l)) problems.push(`Activity ${a.id} references missing lesson ${l}`);
    if ((a.type === 'scenario-decision' || a.type === 'run-the-business') && !scenarios.has(a.scenarioId)) {
      problems.push(`Activity ${a.id} references missing scenario ${a.scenarioId}`);
    }
    if (a.type === 'process-order') {
      const stepIds = a.steps.map((s) => s.id).sort().join(',');
      if ([...a.correctOrder].sort().join(',') !== stepIds) problems.push(`Activity ${a.id}: correctOrder must list every step once`);
    }
    if (a.type === 'record-audit') {
      const reasonIds = new Set(a.reasons.map((r) => r.id));
      for (const c of a.cases) if (!reasonIds.has(c.answer)) problems.push(`Activity ${a.id} case ${c.id}: answer "${c.answer}" is not one of its reasons`);
    }
    if (a.type === 'exception-hunt') {
      for (const c of a.cases) {
        for (const l of [...c.po.lines, ...c.invoice.lines]) {
          if (!materialIds.has(l.materialId)) problems.push(`Activity ${a.id} case ${c.id}: unknown material ${l.materialId}`);
        }
      }
    }
  }
  for (const c of courses) {
    if (c.status === 'available' && !c.steps.length) problems.push(`Course ${c.id} is available but has no steps`);
    for (const st of c.steps) {
      if (st.type === 'lesson' && !lessons.has(st.lessonId)) problems.push(`Course ${c.id} lists missing lesson ${st.lessonId}`);
      if (st.type === 'activity' && !activities.has(st.activityId)) problems.push(`Course ${c.id} lists missing activity ${st.activityId}`);
      if (st.type === 'lab' && !labs.has(st.labId)) problems.push(`Course ${c.id} lists missing lab ${st.labId}`);
      if (st.type === 'check') {
        st.questions.forEach((q, i) => {
          if (q.answer >= q.options.length) problems.push(`Course ${c.id} check ${st.id} question ${i}: answer is out of range`);
        });
      }
    }
  }
  for (const lab of labs.values()) {
    if (!scenarios.has(lab.scenarioId)) problems.push(`Lab ${lab.id} references missing scenario ${lab.scenarioId}`);
    if (lab.debrief) checkLessonLink(`Lab ${lab.id} debrief`, lab.debrief.lessonId, lab.debrief.screen);
    for (const t of lab.tasks) {
      const d = t.done;
      // A material check may name a material the student creates in the lab.
      if (d.kind !== 'material' && 'materialId' in d && d.materialId && !materialIds.has(d.materialId) && !labMaterials(lab).has(d.materialId)) problems.push(`Lab ${lab.id} task ${t.id}: unknown material ${d.materialId}`);
      if ('vendorId' in d && d.vendorId && !vendorIds.has(d.vendorId)) problems.push(`Lab ${lab.id} task ${t.id}: unknown vendor ${d.vendorId}`);
    }
  }
  for (const s of scenarios.values()) {
    const known = new Set([...materialIds, ...(s.extraMaterials ?? []).map((m) => m.id)]);
    for (const id of Object.keys(s.materialOverrides ?? {})) if (!materialIds.has(id)) problems.push(`Scenario ${s.id}: overrides unknown material ${id}`);
    for (const [v, o] of Object.entries(s.vendorOverrides ?? {})) {
      if (!vendorIds.has(v)) problems.push(`Scenario ${s.id}: overrides unknown vendor ${v}`);
      for (const id of Object.keys(o.prices ?? {})) if (!known.has(id)) problems.push(`Scenario ${s.id}: vendor ${v} prices unknown material ${id}`);
    }
    for (const f of s.config?.forecast ?? []) if (!known.has(f.materialId)) problems.push(`Scenario ${s.id}: forecast for unknown material ${f.materialId}`);
    for (const id of Object.keys(s.inventory)) if (!known.has(id)) problems.push(`Scenario ${s.id}: unknown material ${id}`);
    for (const po of s.openPurchaseOrders ?? []) if (!vendorIds.has(po.vendorId)) problems.push(`Scenario ${s.id}: unknown vendor ${po.vendorId}`);
    for (const so of s.openSalesOrders ?? []) if (!customerIds.has(so.customerId)) problems.push(`Scenario ${s.id}: unknown customer ${so.customerId}`);
    for (const d of s.config?.demand ?? []) {
      for (const c of d.customerIds) if (!customerIds.has(c)) problems.push(`Scenario ${s.id}: unknown customer ${c}`);
    }
  }
  return problems;
}
