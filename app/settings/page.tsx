import { headers } from "next/headers";
import { apiKeyFor } from "@/lib/auth";
import { hasDb } from "@/lib/db";
import CopyField from "@/components/CopyField";
import SettingsPanel from "@/components/SettingsPanel";
import Shell from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const h = await headers();
  const o = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const key = process.env.BOARD_PASSCODE ? await apiKeyFor(process.env.BOARD_PASSCODE) : "";
  return (
    <Shell active="Settings">
      <header className="page-head">
        <p className="eyebrow">Study Board</p>
        <h1>Settings</h1>
        <p className="sub">Connections, automation, Claude connector and your profile</p>
      </header>
      <div className="narrow">
      {hasDb()
        ? <SettingsPanel />
        : <section className="card"><p>No database configured (DATABASE_URL). The board runs read-only from Moodle; tracking, planning and automation need the database. See docs/SETUP.md.</p></section>}
      <section className="card">
        <h3>Claude connector (MCP)</h3>
        <p>On claude.ai: Settings → Connectors → Add custom connector. Name it Study Board and use this URL, then sign in with your board passcode.</p>
        <CopyField value={`${o}/mcp`} />
      </section>
      <section className="card">
        <h3>Board API key</h3>
        <p>For scheduled callers (GitHub Actions tick, Claude tasks). Store it only in a secrets field (GitHub repository secret, Claude&apos;s secure key form), never in a chat. Changing your passcode changes this key.</p>
        <CopyField value={key} secret />
      </section>
      <p><a href="/connect-moodle">Connect Moodle</a></p>
      </div>
    </Shell>
  );
}
