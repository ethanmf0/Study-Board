// Everything here is derived from BOARD_PASSCODE: change the passcode and every
// session, API key and connector sign-in stops working at once.
export const COOKIE = "sb_auth";
const enc = new TextEncoder();

async function hmac(secret: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const sessionValue = async (passcode: string) => hex(await hmac(passcode, "study-board-session-v1"));
export const apiKeyFor = async (passcode: string) => "sbk_" + hex(await hmac(passcode, "study-board-api-key-v1"));

export async function isApiKey(header: string | null): Promise<boolean> {
  const passcode = process.env.BOARD_PASSCODE;
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  if (!passcode || !m) return false;
  return safeEqual(m[1], await apiKeyFor(passcode));
}

// Signed, expiring tokens for the connector sign-in (no database needed).
export async function signToken(payload: Record<string, unknown>, purpose: string): Promise<string> {
  const passcode = process.env.BOARD_PASSCODE;
  if (!passcode) throw new Error("BOARD_PASSCODE is not set");
  const body = b64url(JSON.stringify({ ...payload, p: purpose }));
  return `${body}.${b64url(await hmac(passcode, "study-board-token-v1." + body))}`;
}
export async function verifyToken<T extends Record<string, unknown>>(token: string, purpose: string): Promise<T | null> {
  const passcode = process.env.BOARD_PASSCODE;
  const [body, sig] = token.split(".");
  if (!passcode || !body || !sig) return null;
  if (!safeEqual(sig, b64url(await hmac(passcode, "study-board-token-v1." + body)))) return null;
  try {
    const data = JSON.parse(fromB64url(body));
    if (data.p !== purpose) return null;
    if (typeof data.exp === "number" && data.exp < Date.now() / 1000) return null;
    return data as T;
  } catch {
    return null;
  }
}

export async function sha256b64url(s: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}
