import { NextRequest, NextResponse } from "next/server";
import { buildDailyEmail, sendEmail, emailConfig } from "@/lib/email";
import { handle, ok, bad } from "@/lib/api";
import { origin } from "@/lib/oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// GET → preview today's email as HTML (nothing is sent). POST → send it now (only if EMAIL_ENABLED=true).
export const GET = handle(async (req: NextRequest) => {
  const m = await buildDailyEmail(origin(req));
  return new NextResponse(`<!doctype html><meta charset="utf-8"><title>${m.subject}</title><p style="font:13px sans-serif;color:#888">Preview only — subject: ${m.subject}</p>${m.html}`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
});

export const POST = handle(async (req: NextRequest) => {
  const cfg = emailConfig();
  if (!cfg.enabled) return bad("Email is off. Set EMAIL_ENABLED=true in Vercel once you approve the settings.");
  await sendEmail(await buildDailyEmail(origin(req)), "test");
  return ok({ sent: true, to: cfg.to.replace(/(^.).*(@.*$)/, "$1…$2") });
});
