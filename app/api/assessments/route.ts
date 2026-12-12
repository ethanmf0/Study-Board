import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { handle, ok, bad, body, pick } from "@/lib/api";

export const dynamic = "force-dynamic";
const EDITABLE = ["title", "kind", "due_at", "due_status", "weighting", "format", "topics", "status", "notes", "mark", "mark_percent", "feedback", "module_code", "url", "instructions"] as const;

// GET: all assessments (past and future). POST: add a manual one. PATCH: edit (Moodle rows remember the
// fields you changed in `overrides`, so sync won't overwrite them). DELETE: manual rows only.
export const GET = handle(async () => ok(await db()`select * from assessments where removed_at is null order by due_at nulls last`));

export const POST = handle(async (req: NextRequest) => {
  const b = await body(req);
  if (!b.title) return bad("title is required");
  const v = pick(b, EDITABLE);
  if (v.due_status && !["manual", "estimated"].includes(String(v.due_status))) return bad("due_status must be manual or estimated for manual entries");
  const [row] = await db()`insert into assessments ${db()({ ...v, source: "manual", due_status: v.due_status ?? "manual" } as never)} returning *`;
  return ok(row, 201);
});

export const PATCH = handle(async (req: NextRequest) => {
  const b = await body(req);
  const id = Number(b.id);
  const v = pick(b, EDITABLE);
  if (!id || !Object.keys(v).length) return bad("id and at least one field are required");
  const sql = db();
  const [cur] = await sql`select source, overrides from assessments where id = ${id}`;
  if (!cur) return bad("not found", 404);
  if (cur.source === "moodle" && "due_at" in v && !v.due_status) v.due_status = "manual";
  const overrides = cur.source === "moodle" ? { ...(cur.overrides ?? {}), ...Object.fromEntries(Object.keys(v).filter((k) => ["title", "kind", "due_at"].includes(k)).map((k) => [k, true])) } : cur.overrides;
  if (v.weighting !== undefined) (v as Record<string, unknown>).weighting_source = v.weighting === null ? null : "manual";
  if (v.mark !== undefined && cur.source) (v as Record<string, unknown>).mark_source = (v as Record<string, unknown>).mark_source ?? "estimate";
  const [row] = await sql`update assessments set ${sql({ ...v, overrides: sql.json(overrides), updated_at: new Date() } as never)} where id = ${id} returning *`;
  return ok(row);
});

export const DELETE = handle(async (req: NextRequest) => {
  const id = Number(req.nextUrl.searchParams.get("id"));
  const sql = db();
  const [r] = await sql`delete from assessments where id = ${id} and source = 'manual' returning id`;
  if (!r) {
    // Moodle rows: clear your overrides instead of deleting.
    const [m] = await sql`update assessments set overrides = '{}', due_status = 'confirmed' where id = ${id} and source = 'moodle' returning id`;
    return m ? ok({ reset: id }) : bad("not found", 404);
  }
  return ok({ deleted: id });
});
