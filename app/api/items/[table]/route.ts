import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { handle, ok, bad, body, pick } from "@/lib/api";

export const dynamic = "force-dynamic";

// Simple CRUD for small personal tables. Column whitelists prevent writing anything else.
const TABLES: Record<string, { cols: string[]; order: string }> = {
  commitments: { cols: ["title", "weekday", "on_date", "start_time", "end_time", "location", "active"], order: "weekday nulls last, start_time" },
  office_hours: { cols: ["module_code", "staff_name", "role", "email", "location", "times", "booking_url", "notes"], order: "module_code, staff_name" },
  weaknesses: { cols: ["module_code", "topic_id", "lecture_id", "kind", "description", "resolved_at"], order: "resolved_at nulls first, last_seen desc" },
};

type Ctx = { params: Promise<{ table: string }> };
const spec = async (ctx: Ctx) => { const { table } = await ctx.params; return TABLES[table] ? { table, ...TABLES[table] } : null; };

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const t = await spec(ctx);
  if (!t) return bad("unknown table", 404);
  return ok(await db().unsafe(`select * from ${t.table} order by ${t.order} limit 500`));
});

export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const t = await spec(ctx);
  if (!t) return bad("unknown table", 404);
  const v = pick(await body(req), t.cols);
  if (!Object.keys(v).length) return bad("no fields");
  if (t.table === "commitments" && (!/^\d\d:\d\d$/.test(String(v.start_time)) || !/^\d\d:\d\d$/.test(String(v.end_time)))) return bad("start_time and end_time must be HH:MM");
  if (t.table === "weaknesses") (v as Record<string, unknown>).source = "manual";
  const sql = db();
  const [r] = await sql`insert into ${sql(t.table)} ${sql(v as never)} returning *`;
  return ok(r, 201);
});

export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const t = await spec(ctx);
  if (!t) return bad("unknown table", 404);
  const b = await body(req);
  const v = pick(b, t.cols);
  if (!b.id || !Object.keys(v).length) return bad("id and a field are required");
  const sql = db();
  const [r] = await sql`update ${sql(t.table)} set ${sql(v as never)} where id = ${Number(b.id)} returning *`;
  return r ? ok(r) : bad("not found", 404);
});

export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const t = await spec(ctx);
  if (!t) return bad("unknown table", 404);
  const sql = db();
  const [r] = await sql`delete from ${sql(t.table)} where id = ${Number(req.nextUrl.searchParams.get("id"))} returning id`;
  return r ? ok({ deleted: r.id }) : bad("not found", 404);
});
