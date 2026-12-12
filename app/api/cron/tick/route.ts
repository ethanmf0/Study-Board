import { NextRequest } from "next/server";
import { runTick } from "@/lib/automation";
import { handle, ok } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET /api/cron/tick            — Vercel Cron / GitHub Actions: does whatever is due.
// GET /api/cron/tick?force=moodle,plan — run named steps now (moodle, timetable, ai-collect, ai-submit, plan, email, all).
export const GET = handle(async (req: NextRequest) => {
  const force = (req.nextUrl.searchParams.get("force") ?? "").split(",").filter(Boolean);
  return ok(await runTick(req.headers.get("user-agent")?.includes("vercel-cron") ? "cron" : "api", force));
});
