import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { handle, ok, bad, body, pick } from "@/lib/api";

export const dynamic = "force-dynamic";
const EDITABLE = ["title", "author", "publication", "url", "module_code", "week", "topic", "status", "due_at", "kind", "summary_md"] as const;

// GET ?module=&status=  (summary text only with ?id=)
export const GET = handle(async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  const sql = db();
  if (sp.get("id")) {
    const [r] = await sql`select r.*, res.filename, res.fileurl from readings r left join resources res on res.id = r.resource_id where r.id = ${Number(sp.get("id"))}`;
    return r ? ok(r) : bad("not found", 404);
  }
  const mod = sp.get("module"), st = sp.get("status");
  return ok(await sql`select r.id, r.source, r.module_code, r.week, r.section_name, r.title, r.author, r.publication, r.url, r.topic, r.kind, r.status,
      r.due_at, r.instructions, r.summary_at, r.summary_source, (r.summary_md is not null) as has_summary, r.created_at, res.filename, res.fileurl
    from readings r left join resources res on res.id = r.resource_id
    where r.removed_at is null ${mod ? sql`and r.module_code = ${mod}` : sql``} ${st ? sql`and r.status = ${st}` : sql``}
    order by r.module_code, r.week nulls last, r.id`);
});

export const POST = handle(async (req: NextRequest) => {
  const b = await body(req);
  if (!b.title) return bad("title is required");
  const [r] = await db()`insert into readings ${db()({ ...pick(b, EDITABLE), source: "manual" } as never)} returning *`;
  return ok(r, 201);
});

export const PATCH = handle(async (req: NextRequest) => {
  const b = await body(req);
  const v = pick(b, EDITABLE);
  if (!b.id || !Object.keys(v).length) return bad("id and a field are required");
  const sql = db();
  const extra: Record<string, unknown> = { updated_at: new Date() };
  if ("summary_md" in v) { extra.summary_at = new Date(); extra.summary_source = b.summary_source === "mcp" ? "mcp" : "manual"; }
  if ("title" in v) extra.overrides = sql.json({ title: true });
  const [r] = await sql`update readings set ${sql({ ...v, ...extra } as never)} where id = ${Number(b.id)} returning id, status, title`;
  return r ? ok(r) : bad("not found", 404);
});
