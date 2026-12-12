import { db, getSetting, hasDb } from "@/lib/db";
import { aiConfig, monthSpend } from "@/lib/ai/pipeline";
import { emailConfig } from "@/lib/email";
import { handle, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

// Health and automation status for the Settings page and for Claude (no secrets).
export const GET = handle(async () => {
  const ai = aiConfig();
  const em = emailConfig();
  const env = {
    database: hasDb(), moodleToken: !!process.env.MOODLE_TOKEN?.trim(), timetable: !!process.env.TIMETABLE_ICS_URL?.trim(),
    passcode: !!process.env.BOARD_PASSCODE, cronSecret: !!process.env.CRON_SECRET,
    ai: { enabled: ai.enabled, flag: ai.flag, hasKey: ai.hasKey, model: ai.model, lecturesPerDay: ai.lecturesPerDay, readingsPerDay: ai.readingsPerDay, monthlyBudgetUsd: ai.monthlyBudgetUsd },
    email: { enabled: em.enabled, provider: em.provider, configured: em.configured, toSet: !!em.to, time: em.time },
  };
  if (!hasDb()) return ok({ env });
  const sql = db();
  const [runs, logs, lectures, jobs, emails, counts, site, lastTick] = await Promise.all([
    sql`select id, kind, trigger, started_at, finished_at, status, stats, errors, jsonb_array_length(changes) as change_count from sync_runs order by id desc limit 15`,
    sql`select at, level, scope, message from app_log where level <> 'info' order by id desc limit 25`,
    sql`select module_code, status, count(*)::int as n from lectures group by 1, 2 order by 1, 2`,
    sql`select id, kind, status, item_ids, model, submitted_at, collected_at, input_tokens, output_tokens, est_cost_usd from ai_jobs order by id desc limit 10`,
    sql`select at, kind, status, error from email_log order by id desc limit 5`,
    sql`select (select count(*) from modules)::int as modules, (select count(*) from resources where removed_at is null)::int as resources,
      (select count(*) from assessments where removed_at is null)::int as assessments, (select count(*) from readings where removed_at is null)::int as readings,
      (select count(*) from grades)::int as grades, (select count(*) from revision_notes)::int as notes, (select count(*) from topics)::int as topics,
      (select count(*) from timetable_events)::int as classes`,
    getSetting("moodle_site", null), getSetting("last_tick", null),
  ]);
  return ok({ env, counts: counts[0], site, lastTick, runs, logs, lectures, jobs, emails, aiSpendThisMonth: await monthSpend() });
});
