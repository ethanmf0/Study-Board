import { NextRequest } from "next/server";
import { syncMoodle } from "@/lib/sync/moodle-sync";
import { syncTimetable } from "@/lib/sync/timetable-sync";
import { syncSheet } from "@/lib/sync/sheet-sync";
import { syncTexts } from "@/lib/sync/text-sync";
import { syncNotes } from "@/lib/sync/notes-sync";
import { sheetConfigured } from "@/lib/sheet";
import { handle, ok, body, bad } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST /api/sync {"what":"moodle"|"timetable"|"sheet"|"notes"|"texts"|"all"}
export const POST = handle(async (req: NextRequest) => {
  const { what = "all" } = await body<{ what?: string }>(req);
  const out: Record<string, unknown> = {};
  if (what === "moodle" || (what === "all" && process.env.MOODLE_TOKEN?.trim())) {
    if (!process.env.MOODLE_TOKEN?.trim()) return bad("MOODLE_TOKEN is not set. See Connect Moodle.", 400);
    out.moodle = await syncMoodle("manual");
  }
  if ((what === "timetable" || what === "all") && process.env.TIMETABLE_ICS_URL?.trim()) out.timetable = await syncTimetable("manual");
  if (what === "sheet") out.sheet = await syncSheet("manual");
  else if (what === "all" && sheetConfigured()) out.sheet = await syncSheet("manual");
  if (what === "notes") out.notes = await syncNotes();
  if (what === "texts") out.texts = await syncTexts(Date.now() + 240000);
  return ok(out);
});
