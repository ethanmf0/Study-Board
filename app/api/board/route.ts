import { NextResponse } from "next/server";
import { safeLoadBoard } from "@/lib/board";

export const dynamic = "force-dynamic";

// JSON version of the board, behind the same passcode, for scheduled tasks and connectors.
export async function GET() {
  return NextResponse.json(await safeLoadBoard(), { headers: { "Cache-Control": "no-store" } });
}
