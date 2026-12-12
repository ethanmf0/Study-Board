import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { generatePlan, updateTask } from "@/lib/plan-db";
import { londonDate } from "@/lib/planner";
import { handle, ok, bad, body } from "@/lib/api";

export const dynamic = "force-dynamic";

// GET ?day=YYYY-MM-DD&regenerate=1
export const GET = handle(async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  return ok(await generatePlan(sp.get("day") ?? londonDate(new Date()), { regenerate: sp.get("regenerate") === "1" }));
});

// POST manual task {day?, title, minutes?, module_code?, why?, activity?, start_at?}
export const POST = handle(async (req: NextRequest) => {
  const b = await body(req);
  if (!b.title) return bad("title is required");
  const [t] = await db()`insert into plan_tasks (day, title, minutes, module_code, why, activity, start_at, source)
    values (${(b.day as string) ?? londonDate(new Date())}, ${String(b.title)}, ${Number(b.minutes ?? 30)}, ${(b.module_code as string) ?? null},
      ${(b.why as string) ?? null}, ${(b.activity as string) ?? null}, ${(b.start_at as string) ?? null}, 'manual') returning *`;
  return ok(t, 201);
});

// PATCH {id, status: done|todo|postponed|dropped, minutes?, title?, start_at?}
export const PATCH = handle(async (req: NextRequest) => {
  const b = await body(req);
  if (b.status && !["done", "todo", "postponed", "dropped"].includes(String(b.status))) return bad("bad status");
  const t = await updateTask(Number(b.id), b as never);
  return t ? ok(t) : bad("not found", 404);
});
