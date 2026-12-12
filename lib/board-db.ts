// Board data from the database (filled by the Moodle and timetable syncs). Same shape as live mode.
import { db, getSetting } from "./db";
import { startBy, studyDays, type BoardData, type Deadline } from "./board";
import { MODULES } from "./student-profile";

const DAY = 86400000;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

export async function loadBoardFromDb(): Promise<BoardData> {
  const sql = db();
  const days = (await getSetting<string[] | null>("study_days", null)) ?? studyDays();
  const [mods, assess, tt, reads, grades, ann, site, last, runs] = await Promise.all([
    sql`select code, name, moodle_id from modules where active order by code`,
    sql`select * from assessments where removed_at is null and (due_at is null or due_at > now() - interval '1 day') order by due_at nulls last`,
    sql`select * from timetable_events where end_at > now() - interval '12 hours' and start_at < now() + interval '15 days' order by start_at`,
    sql`select r.*, (r.summary_md is not null) as has_summary from readings r where removed_at is null
          and (status in ('to_read','reading') or updated_at > now() - interval '14 days') order by coalesce(week, 99), updated_at desc limit 300`,
    sql`select * from grades order by is_course_total desc, module_code, graded_at nulls last`,
    sql`select * from announcements where posted_at > now() - interval '21 days' order by posted_at desc limit 20`,
    getSetting<{ name?: string } | null>("moodle_site", null),
    getSetting<{ at: string; status: string } | null>("last_moodle_sync", null),
    sql`select kind, status, errors, finished_at from sync_runs where id in (select max(id) from sync_runs group by kind)`,
  ]);

  const deadlines: Deadline[] = assess.filter((a) => a.due_at).map((a) => {
    const due = new Date(a.due_at);
    return {
      id: Number(a.id), title: a.title, course: a.module_code ?? "", due: due.toISOString(),
      startBy: startBy(due, days).toISOString(),
      bookOfficeHours: [new Date(due.getTime() - 14 * DAY).toISOString(), new Date(due.getTime() - 7 * DAY).toISOString()],
      url: a.url ?? undefined, instructions: a.instructions ?? undefined, kind: a.kind, source: a.source, dueStatus: a.due_status,
      weighting: a.weighting === null ? null : Number(a.weighting), status: a.status, previousDue: iso(a.previous_due_at), mark: a.mark,
    };
  });

  const errors: string[] = [];
  for (const r of runs) if (r.status === "failed" || r.status === "partial") {
    for (const e of (r.errors as string[]).slice(0, 4)) errors.push(`${r.kind === "moodle" ? "Moodle sync" : r.kind}: ${e}`);
  }
  if (!last) errors.push("Moodle has not been synced yet. Open Settings → Sync now, or wait for the scheduled sync.");
  else if (Date.now() - new Date(last.at).getTime() > 36 * 3600000) errors.push(`Last successful Moodle sync was ${new Date(last.at).toUTCString()}. Check Settings → Sync.`);
  if (!process.env.MOODLE_TOKEN?.trim()) errors.push("MOODLE_TOKEN is not set: showing the last synced data. See Connect Moodle.");

  return {
    mode: "database", demo: false, lastSync: last,
    name: site?.name ?? "Study Board", generatedAt: new Date().toISOString(), studyDays: days,
    modules: mods.length ? mods.map((m) => ({ id: m.moodle_id ?? 0, code: m.code, name: m.name })) : MODULES.map((m, i) => ({ id: i, code: m.code, name: m.name })),
    deadlines,
    seminars: tt.map((e) => ({ start: iso(e.start_at)!, end: iso(e.end_at)!, title: `${e.title} [${e.kind}]`, location: e.location, detail: e.detail, kind: e.kind, module: e.module_code })),
    readings: reads.map((r) => ({ id: Number(r.id), course: r.module_code ?? "", section: r.section_name, name: r.title, kind: r.kind, url: r.url ?? undefined,
      instructions: r.instructions, updated: iso(r.updated_at)!, status: r.status, hasSummary: r.has_summary })),
    grades: grades.map((g) => ({ course: g.module_code ?? "", grade: g.grade ?? "", percent: g.percent === null ? null : Number(g.percent),
      item: g.is_course_total ? "Module total" : g.item_name, feedback: g.feedback, weight: g.weight, source: g.source })),
    announcements: ann.map((a) => ({ course: a.module_code, subject: a.subject, posted: iso(a.posted_at), url: a.url })),
    errors,
  };
}
