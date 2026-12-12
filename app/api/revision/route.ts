import { NextRequest } from "next/server";
import { getWeek, revisionIndex } from "@/lib/revision";
import { saveNote } from "@/lib/notes/save";
import { handle, ok, bad } from "@/lib/api";

export const dynamic = "force-dynamic";

// GET /api/revision -> index; /api/revision?id=... -> one lecture's full notes
export const GET = handle(async (req: NextRequest) => {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return ok(await revisionIndex());
  const w = await getWeek(id);
  return w ? ok(w) : bad("not found", 404);
});

// POST text/markdown (or JSON {markdown, strict?}) — store a note written in the notes/README.md format.
// Used by Claude sessions and scripts; the board validates it before saving.
export const POST = handle(async (req: NextRequest) => {
  const type = req.headers.get("content-type") ?? "";
  const b = type.includes("json") ? await req.json() : { markdown: await req.text() };
  if (!b.markdown || typeof b.markdown !== "string") return bad("markdown is required");
  const res = await saveNote(b.markdown, b.source === "mcp" ? "mcp" : "manual", { strict: b.strict !== false, model: b.model });
  return ok(res, res.ok ? 201 : 422);
});
