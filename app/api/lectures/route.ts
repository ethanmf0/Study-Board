import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { submitDailyBatch, collectBatches, aiConfig } from "@/lib/ai/pipeline";
import { handle, ok, bad, body } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET: lecture inventory with file names and note status.
export const GET = handle(async (req: NextRequest) => {
  const mod = req.nextUrl.searchParams.get("module");
  const sql = db();
  const rows = await sql`select l.*,
      (select coalesce(json_agg(json_build_object('id', r.id, 'name', r.filename, 'category', r.category, 'file', r.fileurl)), '[]') from resources r where r.id = any(l.resource_ids || l.related_ids)) as files,
      exists (select 1 from revision_notes n where n.id = l.id) as has_note
    from lectures l ${mod ? sql`where l.module_code = ${mod}` : sql``}
    order by l.module_code, l.week nulls last, l.id`;
  return ok({ lectures: rows, ai: aiConfig() });
});

// POST {action: "generate", ids: [...]}  — queue specific lectures now (needs ANTHROPIC_API_KEY; counts toward the budget)
//      {action: "collect"}               — fetch finished batches now
//      {action: "reset", id}             — mark a lecture pending again (e.g. slides changed)
//      {action: "skip", id}              — exclude from generation
export const POST = handle(async (req: NextRequest) => {
  const b = await body<{ action: string; ids?: string[]; id?: string; priority?: number }>(req);
  const sql = db();
  if (b.action === "generate") {
    if (!aiConfig().hasKey) return bad("ANTHROPIC_API_KEY is not set.");
    if (!aiConfig().flag) return bad("AI generation is not approved yet (AI_GENERATION_ENABLED is not true).");
    return ok(await submitDailyBatch({ force: true, ids: b.ids }));
  }
  if (b.action === "collect") return ok(await collectBatches());
  if (b.action === "reset" && b.id) return ok((await sql`update lectures set status = 'pending', attempts = 0, last_error = null where id = ${b.id} returning id`)[0] ?? null);
  if (b.action === "skip" && b.id) return ok((await sql`update lectures set status = 'skipped' where id = ${b.id} returning id`)[0] ?? null);
  if (b.action === "priority" && b.id) return ok((await sql`update lectures set priority = ${Number(b.priority ?? 10)} where id = ${b.id} returning id`)[0] ?? null);
  return bad("unknown action");
});
