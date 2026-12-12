import { db } from "@/lib/db";
import { handle, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

// Subtopic self-ratings from the Google Sheet, in sheet order, for the mastery heatmaps.
export const GET = handle(async () => {
  const sql = db();
  const [rows, last] = await Promise.all([
    sql`select id, module_code as module, main_topic, subtopic, description, level, status, last_reviewed, evidence, week
        from subtopics order by module_code, sort`,
    sql`select value from settings where key = 'last_sheet_sync'`,
  ]);
  return ok({ subtopics: rows, lastSync: last[0]?.value ?? null });
});
