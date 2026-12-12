import { NextRequest, NextResponse } from "next/server";
import { getWeek, revisionIndex } from "@/lib/revision";

// /api/revision -> index; /api/revision?id=... -> one lecture's full notes
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json(revisionIndex);
  const w = getWeek(id);
  return w ? NextResponse.json(w) : NextResponse.json({ error: "not found" }, { status: 404 });
}
