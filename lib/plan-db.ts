// Build and persist a day's plan from the database. Manual tasks and your done/postponed/dropped
// choices are kept when the plan is regenerated.
import { db, getSetting, plain } from "./db";
import { planDay, londonDate, londonTime, type PlanTask } from "./planner";
import { startBy, studyDays } from "./board";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TZ = "Europe/London";

export type StoredTask = {
  id: number; day: string; title: string; why: string | null; module_code: string | null; topic: string | null; activity: string | null;
  minutes: number; link: string | null; start_at: string | null; status: string; source: string; auto_key: string | null;
};

export async function generatePlan(dayIso?: string, opts: { regenerate?: boolean } = {}) {
  const sql = db();
  const now = new Date();
  const day = dayIso ? londonTime(new Date(`${dayIso}T12:00:00Z`), "12:00") : now;
  const dayKey = londonDate(day);
  const existing = await sql`select count(*)::int as n from plan_tasks where day = ${dayKey} and source = 'auto'`;
  if (existing[0].n > 0 && !opts.regenerate) return loadPlan(dayKey);

  const s = londonTime(day, "00:00"), e = new Date(s.getTime() + 86400000);
  const days = (await getSetting<string[] | null>("study_days", null)) ?? studyDays();
  const hours = await getSetting<{ start: string; end: string; maxMinutes?: number } | null>("study_hours", null);
  const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short" }).format(day);
  const dow = DAY_NAMES.indexOf(weekday);

  const [classes, commits, deadlines, readings, topics, weak, lectures, seminars] = await Promise.all([
    sql`select start_at, end_at, title from timetable_events where start_at < ${e} and end_at > ${s}`,
    sql`select * from commitments where active and (weekday = ${dow} or on_date = ${dayKey})`,
    sql`select id, title, module_code, due_at, status, weighting, kind from assessments where removed_at is null and due_at > now() and due_at < now() + interval '30 days'`,
    sql`select id, title, module_code, week, due_at, url from readings where removed_at is null and status in ('to_read','reading') order by due_at nulls last, week nulls last limit 20`,
    sql`select id, name, module_code, status, theory_mastery, problem_mastery, last_reviewed, quantitative, lecture_id from topics where kind <> 'objective'`,
    sql`select module_code, count(*)::int as n from weaknesses where resolved_at is null group by module_code`,
    sql`select l.id, l.module_code, l.title, coalesce(l.generated_at, l.created_at) as t,
          exists (select 1 from attempts a where a.lecture_id = l.id) as revised
        from lectures l where l.status = 'done' and coalesce(l.generated_at, l.created_at) > now() - interval '7 days'`,
    sql`select start_at, title, module_code, kind from timetable_events where start_at > now() and start_at < now() + interval '40 hours'`,
  ]);

  const busy = [
    ...classes.map((c) => ({ start: new Date(c.start_at), end: new Date(c.end_at), title: c.title })),
    ...commits.map((c) => ({ start: londonTime(day, c.start_time), end: londonTime(day, c.end_time), title: c.title })),
  ];
  const result = planDay({
    day, now, busy, studyDay: days.includes(weekday) && classes.length === 0,
    dayStart: hours?.start, dayEnd: hours?.end, maxMinutes: hours?.maxMinutes,
    deadlines: deadlines.map((d) => ({ id: Number(d.id), title: d.title, module: d.module_code ?? "", due: new Date(d.due_at),
      startBy: startBy(new Date(d.due_at), days), status: d.status, weighting: d.weighting === null ? null : Number(d.weighting), kind: d.kind })),
    readings: readings.map((r) => ({ id: Number(r.id), title: r.title, module: r.module_code ?? "", week: r.week, due: r.due_at ? new Date(r.due_at) : null, url: r.url })),
    topics: topics.map((t) => ({ id: Number(t.id), name: t.name, module: t.module_code, status: t.status, theory: t.theory_mastery, problem: t.problem_mastery,
      lastReviewed: t.last_reviewed ? new Date(t.last_reviewed) : null, quantitative: t.quantitative, lectureId: t.lecture_id })),
    weaknessCounts: Object.fromEntries(weak.map((w) => [w.module_code ?? "General", w.n])),
    lectures: lectures.map((l) => ({ id: l.id, module: l.module_code, title: l.title, heldOrPosted: new Date(l.t), revised: l.revised })),
    seminars: seminars.map((x) => ({ start: new Date(x.start_at), title: x.title, module: x.module_code, kind: x.kind })),
  });

  // Replace untouched auto tasks; keep manual ones and any task you already acted on.
  await sql.begin(async (tx) => {
    await tx`delete from plan_tasks where day = ${dayKey} and source = 'auto' and status = 'todo'`;
    const acted = new Set((await tx`select auto_key from plan_tasks where day = ${dayKey} and auto_key is not null`).map((r) => r.auto_key));
    for (const t of result.tasks as PlanTask[]) {
      if (acted.has(t.key)) continue;
      await tx`insert into plan_tasks (day, title, why, module_code, topic, activity, minutes, link, start_at, source, auto_key)
        values (${dayKey}, ${t.title}, ${t.why}, ${t.module}, ${t.topic}, ${t.activity}, ${t.minutes}, ${t.link}, ${t.start ?? null}, 'auto', ${t.key})
        on conflict do nothing`;
    }
  });
  return loadPlan(dayKey, { freeMinutes: result.freeMinutes, capacity: result.capacity });
}

export async function loadPlan(dayKey: string, extra: Record<string, number> = {}) {
  const tasks = await db()`select * from plan_tasks where day = ${dayKey} order by start_at nulls last, id`;
  return { day: dayKey, tasks: plain<StoredTask[]>(tasks), ...extra };
}

export async function updateTask(id: number, patch: { status?: string; minutes?: number; title?: string; start_at?: string | null }) {
  const sql = db();
  const [t] = await sql`select * from plan_tasks where id = ${id}`;
  if (!t) return null;
  if (patch.status === "postponed") {
    const next = londonDate(new Date(new Date(`${londonDate(new Date(t.day))}T12:00:00Z`).getTime() + 86400000));
    await sql`insert into plan_tasks (day, title, why, module_code, topic, activity, minutes, link, source, auto_key)
      values (${next}, ${t.title}, ${t.why}, ${t.module_code}, ${t.topic}, ${t.activity}, ${t.minutes}, ${t.link}, 'manual', null)`;
  }
  const [u] = await sql`update plan_tasks set status = coalesce(${patch.status ?? null}, status), minutes = coalesce(${patch.minutes ?? null}, minutes),
    title = coalesce(${patch.title ?? null}, title), start_at = ${patch.start_at === undefined ? t.start_at : patch.start_at}, updated_at = now()
    where id = ${id} returning *`;
  return plain<StoredTask>(u);
}
