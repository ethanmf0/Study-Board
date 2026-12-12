import { NextRequest } from "next/server";
import { origin, json, options } from "@/lib/oauth";

export const OPTIONS = options;
export async function GET(req: NextRequest) {
  const o = origin(req);
  return json({ resource: `${o}/mcp`, authorization_servers: [o], scopes_supported: ["board"], bearer_methods_supported: ["header"] });
}
