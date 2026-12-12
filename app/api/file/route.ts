import { NextRequest, NextResponse } from "next/server";
import { authedFileUrl } from "@/lib/slides";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PART = 4 * 1024 * 1024;

// /api/file?u=<fileurl>&view=1  -> streams the whole file to open in the browser (view=dl saves it instead)
// /api/file?u=<fileurl>&part=N  -> 4 MB parts (for scripts); headers give X-Parts
export async function GET(req: NextRequest) {
  const u = req.nextUrl.searchParams.get("u") ?? "";
  const url = authedFileUrl(u);
  if (!url) return NextResponse.json({ error: "not a Moodle file" }, { status: 400 });
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok || !res.body) return NextResponse.json({ error: `Moodle returned ${res.status}` }, { status: 502 });
  const type = res.headers.get("content-type") ?? "application/octet-stream";

  const view = req.nextUrl.searchParams.get("view");
  if (view) {
    const name = decodeURIComponent(new URL(u).pathname.split("/").pop() ?? "file");
    const headers: Record<string, string> = {
      "Content-Type": type, "Cache-Control": "private, max-age=3600",
      "Content-Disposition": `${view === "dl" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    };
    const len = res.headers.get("content-length");
    if (len) headers["Content-Length"] = len;
    return new Response(res.body, { headers });
  }

  const part = Math.max(0, Number(req.nextUrl.searchParams.get("part") ?? 0) | 0);
  const buf = new Uint8Array(await res.arrayBuffer());
  const parts = Math.max(1, Math.ceil(buf.length / PART));
  if (part >= parts) return NextResponse.json({ error: "no such part" }, { status: 416 });
  return new NextResponse(buf.slice(part * PART, (part + 1) * PART), {
    headers: { "Content-Type": type, "X-Total-Size": String(buf.length), "X-Parts": String(parts), "Cache-Control": "no-store" },
  });
}
