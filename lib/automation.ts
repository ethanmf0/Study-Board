// One idempotent "tick" that does whatever is due. Called by Vercel Cron and/or GitHub Actions
// (see vercel.json and .github/workflows/tick.yml). Safe to call any number of times.
import { db, getSetting, hasDb } from "./db";
import { syncMoodle } from "./sync/moodle-sync";
import { syncTimetable } from "./sync/timetable-sync";
import { syncSheet } from "./sync/sheet-sync";
import { sheetConfigured, serviceAccount } from "./sheet";
import { syncTexts, pendingTexts } from "./sync/text-sync";
import { syncNotes, noteDocs } from "./sync/notes-sync";
import { generatePlan } from "./plan-db";
import { londonDate } from "./planner";
import { buildDailyEmail, sendEmail, sentToday, emailConfig } from "./email";
import { log, errMsg } from "./log";

const hoursSince = (iso?: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : Infinity);
const londonHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());

export type TickStep = { step: string; result: unknown };

export async function runTick(trigger: "cron" | "manual" | "api" = "cron", force: string[] = []) {
  if (!hasDb()) return { ok: false, error: "DATABASE_URL is not set" };
  const started = Date.now();
  const budget = Number(process.env.TICK_BUDGET_MS ?? 240000);
  const out: TickStep[] = [];
  const step = async (name: string, due: boolean, fn: () => Promise<unknown>) => {
    if (!due && !force.includes(name) && !force.includes("all")) return;
    if (Date.now() - started > budget) { out.push({ step: name, result: "deferred to next tick (time budget)" }); return; }
    try { out.push({ step: name, result: await fn() }); }
    catch (e) { out.push({ step: name, result: { error: errMsg(e) } }); await log("error", "tick", `${name}: ${errMsg(e)}`); }
  };
  const interval = Number(process.env.SYNC_INTERVAL_HOURS ?? 6);
  const lastMoodle = await getSetting<{ at: string } | null>("last_moodle_sync", null);
  const [lastAttempt] = await db()`select started_at from sync_runs where kind = 'moodle' order by id desc limit 1`;
  const lastTt = await getSetting<{ at: string } | null>("last_timetable_sync", null);
  const lastSheet = await getSetting<{ at: string } | null>("last_sheet_sync", null);
  const hm = londonHM();

  await step("moodle", !!process.env.MOODLE_TOKEN?.trim() && hoursSince(lastMoodle?.at) >= interval && hoursSince(lastAttempt?.started_at) >= 1,
    async () => { const r = await syncMoodle(trigger); return { status: r.status, stats: r.stats, changes: r.changes.length, errors: r.errors.length }; });
  await step("timetable", !!process.env.TIMETABLE_ICS_URL?.trim() && hoursSince(lastTt?.at) >= interval, () => syncTimetable(trigger));
  // The sheet is cheap to read, so it syncs on every tick (at most once an hour).
  await step("sheet", sheetConfigured() && hoursSince(lastSheet?.at) >= 0.9, () => syncSheet(trigger));
  const lastNotes = await getSetting<{ at: string } | null>("last_notes_sync", null);
  await step("notes", !!serviceAccount() && Object.keys(await noteDocs()).length > 0 && hoursSince(lastNotes?.at) >= 0.9, () => syncNotes());
  await step("plan", hm >= "04:00", async () => { const p = await generatePlan(londonDate(new Date())); return { tasks: p.tasks.length }; });
  const em = emailConfig();
  await step("email", em.enabled && !!em.to && hm >= em.time && !(await sentToday()), async () => {
    await sendEmail(await buildDailyEmail(process.env.BOARD_URL ?? ""));
    return "sent";
  });
  // Last, because it uses whatever time is left: reads the text of new or changed Moodle files.
  await step("texts", !!process.env.MOODLE_TOKEN?.trim() && (await pendingTexts()) > 0, () => syncTexts(started + budget));
  await db()`insert into settings (key, value) values ('last_tick', ${db().json({ at: new Date().toISOString(), trigger, steps: out.map((s) => s.step) })})
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
  return { ok: true, ms: Date.now() - started, steps: out };
}
