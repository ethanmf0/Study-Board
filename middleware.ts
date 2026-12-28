import { NextRequest, NextResponse } from "next/server";
import { COOKIE, sessionValue, safeEqual, isApiKey } from "./lib/auth";

export async function middleware(req: NextRequest) {
  try {
    const passcode = process.env.BOARD_PASSCODE;
    if (!passcode) {
      // Fail closed in production: no passcode set means nobody gets in.
      if (process.env.NODE_ENV === "production" && process.env.DEMO !== "1") {
        return new NextResponse("BOARD_PASSCODE is not set in Vercel.", { status: 503 });
      }
      return NextResponse.next();
    }
    const cookie = req.cookies.get(COOKIE)?.value ?? "";
    if (cookie && safeEqual(cookie, await sessionValue(passcode))) return NextResponse.next();

    if (req.nextUrl.pathname.startsWith("/api/")) {
      // Automations (cron, scripts, Claude sessions) use the board API key instead of a cookie.
      const auth = req.headers.get("authorization");
      if (await isApiKey(auth)) return NextResponse.next();
      // Vercel Cron sends "Authorization: Bearer $CRON_SECRET"; only accepted on /api/cron/*.
      const cron = process.env.CRON_SECRET;
      if (cron && cron.length >= 16 && req.nextUrl.pathname.startsWith("/api/cron/") && auth && safeEqual(auth, `Bearer ${cron}`)) return NextResponse.next();
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  } catch (e) {
    // Never let a failure open the board: show a locked error instead.
    console.error("middleware error", e);
    return new NextResponse("Study Board sign-in check failed. See Vercel logs.", { status: 500 });
  }
}

// /mcp, /oauth and /.well-known check their own sign-in (connector tokens).
export const config = {
  matcher: ["/((?!login|api/login|mcp|oauth|\\.well-known|_next/static|_next/image|favicon.ico|icon.svg|icon-192.png|icon-512.png|apple-icon.png|manifest.webmanifest|robots.txt).*)"],
};
