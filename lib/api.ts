// Small helpers for JSON route handlers. Errors never leak secrets (messages are redacted).
import { NextResponse } from "next/server";
import { DbMissing, plain } from "./db";
import { errMsg, log } from "./log";

export const ok = (data: unknown, status = 200) => NextResponse.json(plain(data), { status, headers: { "Cache-Control": "no-store" } });
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof DbMissing) return bad(e.message, 503);
      await log("error", "api", errMsg(e));
      return bad(errMsg(e), 500);
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  return (await req.json().catch(() => ({}))) as T;
}

/** Pick allowed keys from an object (for PATCH). */
export function pick(o: Record<string, unknown>, keys: readonly string[]) {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => keys.includes(k) && v !== undefined));
}
