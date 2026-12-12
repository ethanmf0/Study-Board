import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { handle, ok, bad } from "@/lib/api";

export const dynamic = "force-dynamic";
const MAX_AUDIO = 4 * 1024 * 1024; // Vercel request bodies are limited to ~4.5 MB (about 8 minutes of Opus audio)

// GET → list (no audio). GET ?audio=<id> → the recording. POST multipart: audio?, transcript, module_code?, lecture_id?, topic?, title?, duration_s?
export const GET = handle(async (req: NextRequest) => {
  const id = req.nextUrl.searchParams.get("audio");
  const sql = db();
  if (id) {
    const [r] = await sql`select audio, audio_mime from voice_notes where id = ${Number(id)} and audio is not null`;
    if (!r) return bad("not found", 404);
    return new NextResponse(new Uint8Array(r.audio), { headers: { "Content-Type": r.audio_mime ?? "audio/webm", "Cache-Control": "private, max-age=86400" } });
  }
  const sp = req.nextUrl.searchParams;
  const lecture = sp.get("lecture"), mod = sp.get("module");
  return ok(await sql`select id, at, module_code, lecture_id, topic, title, transcript, audio_mime, duration_s, (audio is not null) as has_audio
    from voice_notes where true ${lecture ? sql`and lecture_id = ${lecture}` : sql``} ${mod ? sql`and module_code = ${mod}` : sql``}
    order by at desc limit 100`);
});

export const POST = handle(async (req: NextRequest) => {
  const f = await req.formData();
  const audio = f.get("audio");
  let bytes: Buffer | null = null, mime: string | null = null;
  if (audio instanceof Blob && audio.size > 0) {
    if (audio.size > MAX_AUDIO) return bad("Recording is too large (max ~4 MB, about 8 minutes).", 413);
    bytes = Buffer.from(await audio.arrayBuffer());
    mime = audio.type || "audio/webm";
  }
  const s = (k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };
  if (!bytes && !s("transcript")) return bad("Nothing to save");
  const [r] = await db()`insert into voice_notes (module_code, lecture_id, topic, title, transcript, audio, audio_mime, duration_s)
    values (${s("module_code")}, ${s("lecture_id")}, ${s("topic")}, ${s("title")}, ${s("transcript") ?? ""}, ${bytes}, ${mime}, ${s("duration_s") ? Number(s("duration_s")) : null})
    returning id, at`;
  return ok(r, 201);
});

export const PATCH = handle(async (req: NextRequest) => {
  const b = await req.json();
  const [r] = await db()`update voice_notes set transcript = coalesce(${b.transcript ?? null}, transcript), module_code = coalesce(${b.module_code ?? null}, module_code),
    lecture_id = coalesce(${b.lecture_id ?? null}, lecture_id), title = coalesce(${b.title ?? null}, title) where id = ${Number(b.id)} returning id`;
  return r ? ok(r) : bad("not found", 404);
});

export const DELETE = handle(async (req: NextRequest) => {
  const [r] = await db()`delete from voice_notes where id = ${Number(req.nextUrl.searchParams.get("id"))} returning id`;
  return r ? ok({ deleted: r.id }) : bad("not found", 404);
});
