import { NextRequest, NextResponse } from "next/server";

export const origin = (req: NextRequest) => {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}`;
};

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...cors, "Cache-Control": "no-store", ...headers } });
export const options = () => new NextResponse(null, { status: 204, headers: cors });

export const ACCESS_TTL = 60 * 60;            // 1 hour
export const REFRESH_TTL = 60 * 60 * 24 * 90; // 90 days
export const now = () => Math.floor(Date.now() / 1000);
