"use client";
// Tiny fetch helper for client components.
export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}
export const MODULE_NAMES: Record<string, string> = {
  SOCS0030: "Economics I", MATH0045: "Calculus & Linear Algebra", POLS0007: "Social Science Research", SOCS0024: "Sociology",
};
export const LEVELS = ["unassessed", "not_understood", "developing", "competent", "strong"] as const;
export const LEVEL_LABEL: Record<string, string> = { unassessed: "Unassessed", not_understood: "Not understood", developing: "Developing", competent: "Competent", strong: "Strong mastery" };
