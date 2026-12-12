import { NextResponse } from "next/server";
import { listSlides } from "@/lib/slides";
import { hasDb, db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lecture library: every file per module and section/week. Downloads go through /api/file,
// so the Moodle key never leaves the server. Database mode is instant and adds categories and note links.
export async function GET() {
  if (hasDb()) {
    const rows = await db()`select r.id, r.module_code, r.section_id, r.section_name, r.week, r.item_name, r.filename, r.filesize, r.timemodified,
        r.fileurl, r.external_url, r.category, r.modname, r.first_seen,
        (select l.id from lectures l where r.id = any(l.resource_ids || l.related_ids) order by (r.id = any(l.resource_ids)) desc limit 1) as lecture_id,
        (select l.status from lectures l where r.id = any(l.resource_ids || l.related_ids) limit 1) as lecture_status
      from resources r where r.removed_at is null and (r.fileurl is not null or r.external_url is not null)
      order by r.module_code, r.week nulls last, r.section_id, r.item_name, r.filename`;
    const map = new Map<string, { course: string; courseName: string; sectionIndex: number; section: string; week: number | null; files: unknown[] }>();
    for (const r of rows) {
      const k = `${r.module_code}|${r.section_id}`;
      const s = map.get(k) ?? { course: r.module_code, courseName: r.module_code, sectionIndex: r.section_id, section: r.section_name, week: r.week, files: [] as unknown[] };
      s.files.push({
        id: Number(r.id), module: r.item_name, filename: r.filename || r.item_name, size: Number(r.filesize ?? 0),
        modified: r.timemodified ? new Date(r.timemodified).toISOString() : "", category: r.category, isNew: Date.now() - new Date(r.first_seen).getTime() < 7 * 86400000,
        download: r.fileurl ? `/api/file?u=${encodeURIComponent(r.fileurl)}` : null, external: r.external_url, lectureId: r.lecture_id, lectureStatus: r.lecture_status,
      });
      map.set(k, s);
    }
    const notes = new Set((await db()`select id from revision_notes`).map((n) => n.id));
    return NextResponse.json({ sections: [...map.values()], notes: [...notes], mode: "database" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!process.env.MOODLE_TOKEN?.trim()) return NextResponse.json({ error: "MOODLE_TOKEN not set" }, { status: 503 });
  const sections = (await listSlides()).map((s) => ({
    ...s,
    files: s.files.map(({ fileurl, ...f }) => ({ ...f, download: `/api/file?u=${encodeURIComponent(fileurl)}` })),
  }));
  return NextResponse.json({ sections, notes: [], mode: "live" }, { headers: { "Cache-Control": "no-store" } });
}
