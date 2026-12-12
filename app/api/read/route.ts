import { NextRequest, NextResponse } from "next/server";
import { runTool } from "@/lib/mcp-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Same as the connector's read_lecture_file / lecture_files tools, for scripts:
// /api/read?u=<fileurl>&from=1   or   /api/read?module=MATH0045&search=lecture
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  try {
    const out = sp.get("u")
      ? await runTool("read_lecture_file", { file: sp.get("u"), from_page: Number(sp.get("from") ?? 1) })
      : await runTool("lecture_files", { module: sp.get("module") ?? "", search: sp.get("search") ?? "" });
    return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
