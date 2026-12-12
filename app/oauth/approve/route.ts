import { NextRequest, NextResponse } from "next/server";
import { safeEqual, signToken, verifyToken } from "@/lib/auth";
import { now } from "@/lib/oauth";

export async function POST(req: NextRequest) {
  const f = await req.formData();
  const get = (k: string) => String(f.get(k) ?? "");
  const client_id = get("client_id"), redirect_uri = get("redirect_uri"), state = get("state"), challenge = get("code_challenge");
  const client = await verifyToken<{ ru: string[] }>(client_id, "client");
  if (!client || !client.ru.includes(redirect_uri) || !challenge) return new NextResponse("Invalid request", { status: 400 });

  const passcode = process.env.BOARD_PASSCODE ?? "";
  if (!passcode || !safeEqual(get("passcode"), passcode)) {
    await new Promise((r) => setTimeout(r, 800));
    const back = new URL("/oauth/authorize", req.url);
    for (const k of ["client_id", "redirect_uri", "state", "code_challenge", "resource"]) back.searchParams.set(k, get(k));
    back.searchParams.set("code_challenge_method", "S256");
    back.searchParams.set("response_type", "code");
    back.searchParams.set("wrong", "1");
    return NextResponse.redirect(back, 303);
  }
  const code = await signToken({ cid: client_id.slice(-24), ru: redirect_uri, cc: challenge, exp: now() + 300 }, "code");
  const to = new URL(redirect_uri);
  to.searchParams.set("code", code);
  if (state) to.searchParams.set("state", state);
  return NextResponse.redirect(to, 303);
}
