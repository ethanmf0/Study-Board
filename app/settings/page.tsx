import { headers } from "next/headers";
import { apiKeyFor } from "@/lib/auth";
import CopyField from "@/components/CopyField";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const h = await headers();
  const o = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const key = process.env.BOARD_PASSCODE ? await apiKeyFor(process.env.BOARD_PASSCODE) : "";
  return (
    <main>
      <h1>Settings</h1>
      <section className="card">
        <h3>Claude connector (phone)</h3>
        <p>On claude.ai: Settings → Connectors → Add custom connector. Name it Study Board and use this URL, then sign in with your board passcode.</p>
        <CopyField value={`${o}/mcp`} />
      </section>
      <section className="card">
        <h3>Board API key</h3>
        <p>For the daily email task. Paste it only into Claude&apos;s secure key form, never into a chat. Changing your passcode changes this key.</p>
        <CopyField value={key} secret />
      </section>
      <p><a href="/connect-moodle">Connect Moodle</a> · <a href="/">Back to board</a></p>
    </main>
  );
}
