// Timetable ICS → timetable_events. The feed is the source of truth for classes, so future events
// that disappear from the feed are deleted (past ones are kept for history).
import { db } from "../db";
import { fetchTimetable } from "../ics";
import { moduleCodeOf } from "../student-profile";
import { log, errMsg } from "../log";

export function splitKind(title: string) {
  const m = title.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  if (m) return { name: m[1].replace(/^TP:\s*/, ""), kind: m[2] };
  const k = title.match(/\b(Lecture|Seminar|Tutorial|Workshop|Lab|Practical|Class|Exam)\b/i);
  return { name: title.replace(/^TP:\s*/, ""), kind: k ? k[1][0].toUpperCase() + k[1].slice(1).toLowerCase() : "Class" };
}

export async function syncTimetable(trigger = "manual") {
  const sql = db();
  const [run] = await sql`insert into sync_runs (kind, trigger) values ('timetable', ${trigger}) returning id`;
  try {
    const events = await fetchTimetable();
    if (!events) {
      await sql`update sync_runs set finished_at = now(), status = 'failed', errors = ${sql.json(["TIMETABLE_ICS_URL is not set."])} where id = ${run.id}`;
      return { status: "failed" as const, count: 0, error: "TIMETABLE_ICS_URL is not set." };
    }
    const from = Date.now() - 14 * 86400000, to = Date.now() + 200 * 86400000;
    const keep = events.filter((e) => e.end.getTime() > from && e.start.getTime() < to);
    const uids: string[] = [];
    for (const e of keep) {
      const uid = `${e.uid}|${e.start.toISOString()}`;
      uids.push(uid);
      const { name, kind } = splitKind(e.summary);
      await sql`insert into timetable_events (uid, start_at, end_at, title, location, detail, module_code, kind, updated_at)
        values (${uid}, ${e.start}, ${e.end}, ${name}, ${e.location}, ${e.description.slice(0, 2000)}, ${moduleCodeOf(e.summary, e.description)}, ${kind}, now())
        on conflict (uid) do update set start_at = excluded.start_at, end_at = excluded.end_at, title = excluded.title,
          location = excluded.location, detail = excluded.detail, module_code = excluded.module_code, kind = excluded.kind, updated_at = now()`;
    }
    const removed = await sql`delete from timetable_events where start_at > now() and not (uid = any(${uids})) returning uid`;
    const stats = { events: keep.length, removed: removed.length };
    await sql`update sync_runs set finished_at = now(), status = 'ok', stats = ${sql.json(stats)} where id = ${run.id}`;
    await sql`insert into settings (key, value) values ('last_timetable_sync', ${sql.json({ at: new Date().toISOString(), ...stats })})
      on conflict (key) do update set value = excluded.value, updated_at = now()`;
    return { status: "ok" as const, count: keep.length };
  } catch (e) {
    const msg = `Timetable: ${errMsg(e)}`;
    await sql`update sync_runs set finished_at = now(), status = 'failed', errors = ${sql.json([msg])} where id = ${run.id}`;
    await log("error", "timetable", msg);
    return { status: "failed" as const, count: 0, error: msg };
  }
}
