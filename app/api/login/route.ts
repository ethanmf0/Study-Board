import { NextRequest, NextResponse } from "next/server";
import { COOKIE, sessionValue, safeEqual } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const passcode = process.env.BOARD_PASSCODE;
  const form = await req.formData();
  const given = String(form.get("passcode") ?? "");
  const back = new URL("/login?wrong=1", req.url);
  if (!passcode || !safeEqual(given, passcode)) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return NextResponse.redirect(back, 303);
  }
  const res = NextResponse.redirect(new URL("/", req.url), 303);
  res.cookies.set(COOKIE, await sessionValue(passcode), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/", maxAge: 60 * 60 * 24 * 180,
  });
  return res;
}
