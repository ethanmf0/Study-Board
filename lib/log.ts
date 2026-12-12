// Structured logging to the console (Vercel logs) and, when available, the app_log table.
// Never pass secrets here: redact() strips anything that looks like a token or passcode.
import { hasDb, db } from "./db";

const SECRET_PATTERNS = [
  /(wstoken|token|key|passcode|password|secret)=([^&\s"']+)/gi,
  /\b[a-f0-9]{32}\b/gi,                 // Moodle tokens
  /\bsbk_[a-f0-9]{16,}\b/gi,            // board API keys
  /\bsk-ant-[A-Za-z0-9_-]+/g,           // Anthropic keys
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
];

export function redact(s: string): string {
  let out = s;
  for (const p of SECRET_PATTERNS) out = out.replace(p, (m, k) => (typeof k === "string" && m.includes("=") ? `${k}=[redacted]` : "[redacted]"));
  return out;
}

export const errMsg = (e: unknown) => redact(e instanceof Error ? e.message : String(e));

export async function log(level: "info" | "warn" | "error", scope: string, message: string, detail?: unknown) {
  const msg = redact(message);
  const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  fn(`[${scope}] ${msg}`);
  if (!hasDb()) return;
  try {
    await db()`insert into app_log (level, scope, message, detail)
      values (${level}, ${scope}, ${msg}, ${detail === undefined ? null : db().json(JSON.parse(redact(JSON.stringify(detail))))})`;
  } catch (e) {
    console.error("[log] could not write app_log:", errMsg(e));
  }
}
