import { NextRequest } from "next/server";
import { sha256b64url, signToken, verifyToken } from "@/lib/auth";
import { json, options, now, ACCESS_TTL, REFRESH_TTL } from "@/lib/oauth";

export const OPTIONS = options;

async function issue() {
  return {
    access_token: await signToken({ exp: now() + ACCESS_TTL }, "access"),
    refresh_token: await signToken({ exp: now() + REFRESH_TTL }, "refresh"),
    token_type: "Bearer", expires_in: ACCESS_TTL, scope: "board",
  };
}

export async function POST(req: NextRequest) {
  const type = req.headers.get("content-type") ?? "";
  const p: Record<string, string> = type.includes("json")
    ? await req.json().catch(() => ({}))
    : Object.fromEntries(new URLSearchParams(await req.text()));

  if (p.grant_type === "authorization_code") {
    const code = await verifyToken<{ cid: string; ru: string; cc: string }>(p.code ?? "", "code");
    if (!code || code.ru !== p.redirect_uri || (p.client_id && code.cid !== p.client_id.slice(-24))) {
      return json({ error: "invalid_grant" }, 400);
    }
    if (!p.code_verifier || (await sha256b64url(p.code_verifier)) !== code.cc) return json({ error: "invalid_grant", error_description: "PKCE check failed" }, 400);
    return json(await issue());
  }
  if (p.grant_type === "refresh_token") {
    if (!(await verifyToken(p.refresh_token ?? "", "refresh"))) return json({ error: "invalid_grant" }, 400);
    return json(await issue());
  }
  return json({ error: "unsupported_grant_type" }, 400);
}
