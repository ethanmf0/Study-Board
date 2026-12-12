import { NextResponse } from "next/server";
import { listSlides } from "@/lib/slides";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lecture and seminar files per course and week. Downloads go through /api/file,
// so the Moodle key never leaves the server.
export async function GET() {
  if (!process.env.MOODLE_TOKEN?.trim()) return NextResponse.json({ error: "MOODLE_TOKEN not set" }, { status: 503 });
  const sections = (await listSlides()).map((s) => ({
    ...s,
    files: s.files.map(({ fileurl, ...f }) => ({ ...f, download: `/api/file?u=${encodeURIComponent(fileurl)}` })),
  }));
  return NextResponse.json({ sections }, { headers: { "Cache-Control": "no-store" } });
}
