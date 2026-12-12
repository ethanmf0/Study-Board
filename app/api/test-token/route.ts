import { NextRequest, NextResponse } from "next/server";

// Checks a Moodle key without storing it. Behind the board passcode (middleware).
export async function POST(req: NextRequest) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  const t = (token ?? "").trim();
  if (!/^[A-Za-z0-9]{16,64}$/.test(t)) return NextResponse.json({ ok: false, error: "That doesn't look like a Moodle key." });
  const base = (process.env.MOODLE_BASE_URL ?? "https://moodle.ucl.ac.uk").replace(/\/$/, "");
  const body = new URLSearchParams({ wstoken: t, wsfunction: "core_webservice_get_site_info", moodlewsrestformat: "json" });
  try {
    const res = await fetch(`${base}/webservice/rest/server.php`, { method: "POST", body, cache: "no-store" });
    const json = await res.json();
    if (json?.exception) return NextResponse.json({ ok: false, error: json.message ?? json.errorcode });
    return NextResponse.json({ ok: true, name: json.fullname, site: json.sitename });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Could not reach Moodle" });
  }
}
