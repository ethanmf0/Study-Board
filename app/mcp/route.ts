import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { origin, json, options, cors } from "@/lib/oauth";
import { tools, runTool, SERVER_INSTRUCTIONS } from "@/lib/mcp-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const OPTIONS = options;

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

function unauthorized(req: NextRequest) {
  return new NextResponse(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: { ...cors, "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${origin(req)}/.well-known/oauth-protected-resource"` },
  });
}

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handle(m: Rpc) {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "study-board", version: "2.0.0" },
        instructions: SERVER_INSTRUCTIONS,
      });
    }
    case "ping": return reply({});
    case "tools/list":
      return reply({ tools: tools.map(({ name, description, inputSchema, write }) => ({ name, description, inputSchema,
        annotations: write ? { readOnlyHint: false, destructiveHint: false, idempotentHint: false } : { readOnlyHint: true } })) });
    case "tools/call": {
      try {
        const out = await runTool(String(m.params?.name), (m.params?.arguments ?? {}) as Record<string, unknown>);
        return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }] });
      } catch (e) {
        return reply({ content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
  }
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!auth || !(await verifyToken(auth, "access"))) return unauthorized(req);

  const body = await req.json().catch(() => null);
  if (!body) return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  const msgs: Rpc[] = Array.isArray(body) ? body : [body];
  const results = [];
  for (const m of msgs) if (m.id !== undefined && m.id !== null) results.push(await handle(m));
  if (!results.length) return new NextResponse(null, { status: 202, headers: cors });
  return json(Array.isArray(body) ? results : results[0]);
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!auth || !(await verifyToken(auth, "access"))) return unauthorized(req);
  return new NextResponse("Method Not Allowed", { status: 405, headers: { ...cors, Allow: "POST" } });
}
