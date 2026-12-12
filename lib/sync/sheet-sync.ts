// Google Sheet → subtopics. The sheet is the source of truth for the student's self-ratings,
// so each module tab that was read replaces that module's rows. Level changes are kept in
// subtopic_history for charts over time.
import { db } from "../db";
import { fetchSubtopicSheet, sheetConfigured } from "../sheet";
import { log, errMsg } from "../log";

export async function syncSheet(trigger = "manual") {
  const sql = db();
  const [run] = await sql`insert into sync_runs (kind, trigger) values ('sheet', ${trigger}) returning id`;
  try {
    if (!sheetConfigured()) throw new Error("Set GOOGLE_SERVICE_ACCOUNT_JSON and SUBTOPIC_SHEET_ID in Vercel to sync the topic sheet.");
    const { tabs, ignored } = await fetchSubtopicSheet();
    const stats: Record<string, unknown> = { ignored };
    let changed = 0;
    for (const t of tabs) {
      if (!t.rows.length) { stats[t.module] = "tab empty or no Subtopic column; kept existing rows"; continue; }
      await sql.begin(async (tx) => {
        const before = await tx`select main_topic, subtopic, level from subtopics where module_code = ${t.module}`;
        const old = new Map(before.map((r) => [`${r.main_topic}\u001f${r.subtopic}`, r.level as number | null]));
        for (const r of t.rows) {
          await tx`insert into subtopics (module_code, main_topic, subtopic, description, level, status, last_reviewed, evidence, week, sort, updated_at)
            values (${r.module_code}, ${r.main_topic}, ${r.subtopic}, ${r.description}, ${r.level}, ${r.status}, ${r.last_reviewed}, ${r.evidence}, ${r.week}, ${r.sort}, now())
            on conflict (module_code, main_topic, subtopic) do update set description = excluded.description, level = excluded.level,
              status = excluded.status, last_reviewed = excluded.last_reviewed, evidence = excluded.evidence, week = excluded.week,
              sort = excluded.sort, updated_at = now()`;
          const k = `${r.main_topic}\u001f${r.subtopic}`;
          if (!old.has(k) || old.get(k) !== r.level) {
            changed++;
            await tx`insert into subtopic_history (module_code, main_topic, subtopic, level) values (${r.module_code}, ${r.main_topic}, ${r.subtopic}, ${r.level})`;
          }
        }
        const keys = t.rows.map((r) => `${r.main_topic}\u001f${r.subtopic}`);
        await tx`delete from subtopics where module_code = ${t.module} and not ((main_topic || chr(31) || subtopic) = any(${keys}))`;
      });
      stats[t.module] = t.rows.length;
    }
    stats.level_changes = changed;
    await sql`update sync_runs set finished_at = now(), status = 'ok', stats = ${sql.json(stats as never)} where id = ${run.id}`;
    await sql`insert into settings (key, value) values ('last_sheet_sync', ${sql.json({ at: new Date().toISOString(), ...stats } as never)})
      on conflict (key) do update set value = excluded.value, updated_at = now()`;
    return { status: "ok" as const, stats };
  } catch (e) {
    const msg = `Topic sheet: ${errMsg(e)}`;
    await sql`update sync_runs set finished_at = now(), status = 'failed', errors = ${sql.json([msg])} where id = ${run.id}`;
    await log("error", "sheet", msg);
    return { status: "failed" as const, error: msg };
  }
}
