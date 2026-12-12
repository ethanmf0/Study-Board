import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { topicTree, setMastery, masterySuggestions, recommendTopics, type MasteryField } from "@/lib/mastery";
import { MASTERY, type Mastery } from "@/lib/planner";
import { handle, ok, bad, body } from "@/lib/api";

export const dynamic = "force-dynamic";

// GET ?module=  → { topics, suggestions, recommendations }
// GET ?history=<topicId> → mastery events
export const GET = handle(async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  if (sp.get("history")) return ok(await db()`select * from mastery_events where topic_id = ${Number(sp.get("history"))} order by at desc`);
  const [topics, suggestions, recommendations] = await Promise.all([topicTree(sp.get("module") ?? undefined), masterySuggestions(), recommendTopics(10)]);
  return ok({ topics, suggestions, recommendations, levels: MASTERY });
});

// POST: create a topic / subtopic / objective manually.
export const POST = handle(async (req: NextRequest) => {
  const b = await body(req);
  if (!b.name || !b.module_code) return bad("name and module_code are required");
  const sql = db();
  const [r] = await sql`insert into topics (module_code, parent_id, lecture_id, week, kind, name, quantitative, source, notes)
    values (${String(b.module_code)}, ${b.parent_id ? Number(b.parent_id) : null}, ${(b.lecture_id as string) ?? null}, ${b.week ? Number(b.week) : null},
      ${b.parent_id ? (b.kind === "objective" ? "objective" : "subtopic") : "topic"}, ${String(b.name)},
      ${["SOCS0030", "MATH0045"].includes(String(b.module_code))}, 'manual', ${(b.notes as string) ?? null})
    on conflict (module_code, coalesce(parent_id, 0), lower(name)) do nothing returning *`;
  return r ? ok(r, 201) : bad("A topic with that name already exists here", 409);
});

// PATCH {id, field: status|theory_mastery|problem_mastery, level, note?}  or  {id, notes}
export const PATCH = handle(async (req: NextRequest) => {
  const b = await body(req);
  const id = Number(b.id);
  if (!id) return bad("id is required");
  if (b.level) {
    if (!MASTERY.includes(b.level as Mastery)) return bad(`level must be one of ${MASTERY.join(", ")}`);
    await setMastery(id, (b.field as MasteryField) ?? "status", b.level as Mastery, b.source === "suggestion" ? "suggestion-accepted" : b.source === "mcp" ? "mcp" : "manual", b.note as string | undefined);
  }
  if (typeof b.notes === "string") await db()`update topics set notes = ${b.notes}, updated_at = now() where id = ${id}`;
  const [t] = await db()`select * from topics where id = ${id}`;
  return ok(t);
});

export const DELETE = handle(async (req: NextRequest) => {
  const id = Number(req.nextUrl.searchParams.get("id"));
  const [r] = await db()`delete from topics where id = ${id} and source = 'manual' returning id`;
  return r ? ok({ deleted: id }) : bad("Only topics you added by hand can be deleted", 400);
});
