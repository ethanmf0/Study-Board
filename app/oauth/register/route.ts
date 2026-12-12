import { NextRequest } from "next/server";
import { signToken } from "@/lib/auth";
import { json, options, now } from "@/lib/oauth";

export const OPTIONS = options;
// Dynamic client registration: the client id is a signed record of its redirect URLs.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const uris: string[] = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.some((u) => !/^https:\/\//.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u))) {
    return json({ error: "invalid_redirect_uri" }, 400);
  }
  const client_id = await signToken({ ru: uris }, "client");
  return json({
    client_id, client_id_issued_at: now(), redirect_uris: uris,
    client_name: body.client_name ?? "Claude", token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
  }, 201);
}
