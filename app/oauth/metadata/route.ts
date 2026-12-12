import { NextRequest } from "next/server";
import { origin, json, options } from "@/lib/oauth";

export const OPTIONS = options;
export async function GET(req: NextRequest) {
  const o = origin(req);
  return json({
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/oauth/token`,
    registration_endpoint: `${o}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["board"],
  });
}
