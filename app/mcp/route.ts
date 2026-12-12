import { NextRequest, NextResponse } from "next/server";
import { PROFILE_SHORT } from "@/lib/student-profile";
import { verifyToken } from "@/lib/auth";
import { origin, json, options, cors } from "@/lib/oauth";
import { tools, runTool } from "@/lib/mcp-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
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
        serverInfo: { name: "study-board", version: "1.0.0" },
        instructions: "The student's UCL Study Board. Use today_plan for 'what should I do today', deadlines for 'what's due', revision to quiz them, lecture_files + read_lecture_file to read actual lecture slides from Moodle (any week). When teaching from revision notes, cross-check facts and numbers against the original slides (sourceFiles) with read_lecture_file and say if anything differs. Times are UK time. " + PROFILE_SHORT,
      });
    }
    case "ping": return reply({});
    case "tools/list":
      return reply({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })) });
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
