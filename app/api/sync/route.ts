import { NextRequest } from "next/server";
import { syncMoodle } from "@/lib/sync/moodle-sync";
import { syncTimetable } from "@/lib/sync/timetable-sync";
import { handle, ok, body, bad } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST /api/sync {"what":"moodle"|"timetable"|"all"}
export const POST = handle(async (req: NextRequest) => {
  const { what = "all" } = await body<{ what?: string }>(req);
  const out: Record<string, unknown> = {};
  if (what === "moodle" || what === "all") {
    if (!process.env.MOODLE_TOKEN?.trim()) return bad("MOODLE_TOKEN is not set. See Connect Moodle.", 400);
    out.moodle = await syncMoodle("manual");
  }
  if ((what === "timetable" || what === "all") && process.env.TIMETABLE_ICS_URL?.trim()) out.timetable = await syncTimetable("manual");
  return ok(out);
});
