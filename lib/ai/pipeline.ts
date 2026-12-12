// Autonomous note generation on Vercel, without a Claude Code session:
//   collect: finished Message Batches → validate → save notes/summaries → update the inventory
//   submit:  pick up to N lectures (new first, then backlog) → attach their files → submit one batch
// Batches run asynchronously (most finish within an hour, max 24 h) at half the normal API price, so no
// request has to fit inside a serverless function's time limit.
// OFF unless AI_GENERATION_ENABLED=true and ANTHROPIC_API_KEY is set. Spending is capped monthly.
import Anthropic from "@anthropic-ai/sdk";
import { db, getSetting } from "../db";
import { MODULES } from "../student-profile";
import { fileToBlocks } from "./extract";
import { notesSystemPrompt, notesUserPrompt, readingSystemPrompt } from "./prompts";
import { saveNote } from "../notes/save";
import { log, errMsg } from "../log";

export const AI_MODEL = () => process.env.AI_MODEL?.trim() || "claude-opus-5-5";
// USD per million tokens, standard price; batches are billed at 50%. Update if you change AI_MODEL.
const PRICE: Record<string, { in: number; out: number }> = {
  "claude-opus-5-5": { in: 4, out: 20 }, "claude-sonnet-5-5": { in: 2, out: 10 }, "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-fable-5-2": { in: 8, out: 40 },
};

export function aiConfig() {
  return {
    enabled: process.env.AI_GENERATION_ENABLED === "true" && !!process.env.ANTHROPIC_API_KEY?.trim(),
    hasKey: !!process.env.ANTHROPIC_API_KEY?.trim(),
    flag: process.env.AI_GENERATION_ENABLED === "true",
    model: AI_MODEL(),
    lecturesPerDay: Math.max(0, Math.min(6, Number(process.env.AI_LECTURES_PER_DAY ?? 2))),
    readingsPerDay: Math.max(0, Math.min(6, Number(process.env.AI_READINGS_PER_DAY ?? 1))),
    monthlyBudgetUsd: Number(process.env.AI_MONTHLY_BUDGET_USD ?? 15),
    maxAttempts: 3,
  };
}

export function estimateCost(model: string, input: number, output: number) {
  const p = PRICE[model] ?? PRICE["claude-opus-5-5"];
  return ((input * p.in + output * p.out) / 1e6) * 0.5;
}

const client = () => new Anthropic({ maxRetries: 3 });

export async function monthSpend(): Promise<number> {
  const [r] = await db()`select coalesce(sum(est_cost_usd), 0)::float as usd from ai_jobs where submitted_at > date_trunc('month', now())`;
  return Number(r.usd);
}

/** Collect every finished batch. Safe to call often. */
export async function collectBatches() {
  const sql = db();
  const jobs = await sql`select * from ai_jobs where status = 'submitted' order by submitted_at`;
  const report = { checked: jobs.length, saved: [] as string[], failed: [] as { id: string; error: string }[] };
  if (!jobs.length) return report;
  const c = client();
  for (const job of jobs) {
    try {
      const b = await c.messages.batches.retrieve(job.provider_batch_id);
      if (b.processing_status !== "ended") continue;
      let inTok = 0, outTok = 0;
      for await (const r of await c.messages.batches.results(job.provider_batch_id)) {
        const id = r.custom_id;
        if (r.result.type !== "succeeded") {
          const why = r.result.type === "errored" ? `API error: ${r.result.error.error.type}` : r.result.type;
          await markFailed(job.kind, id, why); report.failed.push({ id, error: why }); continue;
        }
        const msg = r.result.message;
        inTok += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
        outTok += msg.usage.output_tokens;
        if (msg.stop_reason === "refusal") { await markFailed(job.kind, id, "Model declined the request"); report.failed.push({ id, error: "refusal" }); continue; }
        const text = msg.content.flatMap((blk) => (blk.type === "text" ? [blk.text] : [])).join("").trim()
          .replace(/^```(?:markdown|md)?\n/, "").replace(/\n```$/, "");
        if (msg.stop_reason === "max_tokens") { await markFailed(job.kind, id, "Output hit the length limit"); report.failed.push({ id, error: "max_tokens" }); continue; }
        if (!id.startsWith("reading-")) {
          const res = await saveNote(text, "ai-batch", { model: job.model, lectureId: id });
          if (res.ok) { report.saved.push(id); if (res.validation.warnings.length) await log("warn", "ai", `${id}: ${res.validation.warnings.join(" ")}`); }
          else { const e = `Validation failed: ${res.validation.problems.join(" ")}`; await markFailed(job.kind, id, e); report.failed.push({ id, error: e }); }
        } else {
          const readingId = Number(id.replace(/^reading-/, ""));
          if (text.length < 800) { await markFailed(job.kind, id, "Summary too short"); report.failed.push({ id, error: "short" }); continue; }
          await sql`update readings set summary_md = ${text}, summary_at = now(), summary_source = 'ai-batch', updated_at = now() where id = ${readingId}`;
          report.saved.push(id);
        }
      }
      await sql`update ai_jobs set status = 'collected', collected_at = now(), input_tokens = ${inTok}, output_tokens = ${outTok},
        est_cost_usd = ${estimateCost(job.model, inTok, outTok)} where id = ${job.id}`;
    } catch (e) {
      await log("error", "ai", `Collecting batch ${job.id} failed: ${errMsg(e)}`);
    }
  }
  if (report.saved.length || report.failed.length) await log(report.failed.length ? "warn" : "info", "ai", `Collected: ${report.saved.length} saved, ${report.failed.length} failed`, report);
  return report;
}

async function markFailed(_kind: string, id: string, error: string) {
  if (!id.startsWith("reading-")) await db()`update lectures set status = 'failed', last_error = ${error}, updated_at = now() where id = ${id}`;
  else await log("warn", "ai", `Reading summary ${id} failed: ${error}`);
}

/** Lectures to do next: never-attempted new uploads first, then the backlog in module/week order. */
export async function nextLectures(limit: number) {
  return db()`select l.* from lectures l
    where l.status in ('pending','failed') and l.attempts < 3 and cardinality(l.resource_ids) > 0
    order by (l.created_at > now() - interval '10 days') desc, l.status = 'failed', l.priority desc,
      array_position(${MODULES.map((m) => m.code)}::text[], l.module_code), l.week nulls last, l.id
    limit ${limit}`;
}

/** Submit today's batch if enabled, within budget, and nothing is already in flight. */
export async function submitDailyBatch(opts: { force?: boolean; ids?: string[] } = {}) {
  const sql = db();
  const cfg = aiConfig();
  if (!cfg.enabled && !opts.force) return { skipped: "AI generation is off (set AI_GENERATION_ENABLED=true and ANTHROPIC_API_KEY)." };
  if (!cfg.hasKey) return { skipped: "ANTHROPIC_API_KEY is not set." };
  const [inflight] = await sql`select count(*)::int as n from ai_jobs where status = 'submitted'`;
  if (inflight.n > 0 && !opts.force) return { skipped: "A batch is still processing." };
  const [today] = await sql`select count(*)::int as n from ai_jobs where submitted_at > date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London'`;
  if (today.n > 0 && !opts.force) return { skipped: "Today's batch was already submitted." };
  const spent = await monthSpend();
  if (spent >= cfg.monthlyBudgetUsd) {
    await log("warn", "ai", `Monthly AI budget reached ($${spent.toFixed(2)} of $${cfg.monthlyBudgetUsd}). Generation paused until next month.`);
    return { skipped: `Monthly budget reached ($${spent.toFixed(2)}).` };
  }

  const background = (await getSetting<{ background?: string } | null>("student_profile", null))?.background;
  const requests: Anthropic.Messages.BatchCreateParams.Request[] = [];
  const lectureIds: string[] = [];
  const lectures = opts.ids?.length ? await sql`select * from lectures where id = any(${opts.ids})` : await nextLectures(cfg.lecturesPerDay);

  for (const l of lectures) {
    try {
      const files = await sql`select id, filename, fileurl, category from resources where id = any(${[...l.resource_ids, ...l.related_ids]}) and fileurl is not null and removed_at is null`;
      const slides = files.filter((f) => l.resource_ids.map(Number).includes(Number(f.id)));
      const related = files.filter((f) => l.related_ids.map(Number).includes(Number(f.id)));
      const content: Anthropic.ContentBlockParam[] = [];
      const skipped: string[] = [];
      for (const f of [...slides, ...related]) {
        try {
          const { blocks, note } = await fileToBlocks(f.filename, f.fileurl, f.category === "solution" ? "official solutions" : f.category);
          content.push(...blocks);
          if (note) skipped.push(note);
        } catch (e) { skipped.push(`${f.filename}: ${errMsg(e)}`); }
      }
      if (!content.some((b) => b.type === "document" || (b.type === "text" && b.text.length > 200))) throw new Error(`No readable slide content (${skipped.join("; ") || "no files"})`);
      const mod = MODULES.find((m) => m.code === l.module_code)!;
      content.push({ type: "text", text: notesUserPrompt({ id: l.id, module: l.module_code, moduleName: mod.name, week: l.week ? `Week ${l.week}` : l.title,
        title: l.title, sources: slides.map((f) => f.filename), related: related.map((f) => ({ name: f.filename, official: f.category === "solution" })), skipped }) });
      requests.push({ custom_id: l.id, params: {
        model: cfg.model, max_tokens: 64000,
        thinking: { type: "adaptive" }, output_config: { effort: "high" },
        system: [{ type: "text", text: notesSystemPrompt(background), cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content }],
      } });
      lectureIds.push(l.id);
    } catch (e) {
      await sql`update lectures set status = 'failed', attempts = attempts + 1, last_error = ${errMsg(e)}, updated_at = now() where id = ${l.id}`;
      await log("warn", "ai", `Could not prepare ${l.id}: ${errMsg(e)}`);
    }
  }

  const readingIds: string[] = [];
  if (!opts.ids?.length && cfg.readingsPerDay > 0) {
    const reads = await sql`select r.id, r.title, r.module_code, res.filename, res.fileurl from readings r join resources res on res.id = r.resource_id
      where r.summary_md is null and r.removed_at is null and res.fileurl is not null and res.filename ~* '\\.(pdf|docx|pptx)$'
      and not exists (select 1 from ai_jobs j where ${"reading-"} || r.id::text = any(j.item_ids) and j.status <> 'failed')
      order by r.week nulls last, r.id limit ${cfg.readingsPerDay}`;
    for (const r of reads) {
      try {
        const { blocks } = await fileToBlocks(r.filename, r.fileurl, "assigned reading");
        if (!blocks.length) continue;
        requests.push({ custom_id: `reading-${r.id}`, params: {
          model: cfg.model, max_tokens: 24000, thinking: { type: "adaptive" }, output_config: { effort: "medium" },
          system: [{ type: "text", text: readingSystemPrompt(background), cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: [...blocks, { type: "text", text: `Module: ${r.module_code}. Reading title on Moodle: ${r.title}. Write the summary.` }] }],
        } });
        readingIds.push(`reading-${r.id}`);
      } catch (e) { await log("warn", "ai", `Could not prepare reading ${r.id}: ${errMsg(e)}`); }
    }
  }

  if (!requests.length) return { skipped: "Nothing to generate (backlog empty or files unreadable)." };
  const batch = await client().messages.batches.create({ requests });
  // One ai_jobs row per kind so collection knows how to store results.
  if (lectureIds.length) {
    await sql`insert into ai_jobs (provider_batch_id, kind, item_ids, model) values (${batch.id}, 'lecture-notes', ${lectureIds}, ${cfg.model})`;
    await sql`update lectures set status = 'queued', attempts = attempts + 1, batch_id = ${batch.id}, queued_at = now(), updated_at = now() where id = any(${lectureIds})`;
  }
  if (readingIds.length) {
    // Same batch id can't be inserted twice (unique); reading results are routed by custom_id prefix instead.
    if (!lectureIds.length) await sql`insert into ai_jobs (provider_batch_id, kind, item_ids, model) values (${batch.id}, 'reading-summary', ${readingIds}, ${cfg.model})`;
    else await sql`update ai_jobs set item_ids = item_ids || ${readingIds}::text[] where provider_batch_id = ${batch.id}`;
  }
  await log("info", "ai", `Submitted batch with ${lectureIds.length} lecture(s) and ${readingIds.length} reading(s)`, { lectureIds, readingIds });
  return { submitted: batch.id, lectures: lectureIds, readings: readingIds };
}
