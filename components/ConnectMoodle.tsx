"use client";
import { useMemo, useState } from "react";

// Gets a Moodle mobile key through the same sign-in the official Moodle app uses.
// Decoding happens in this browser; the key is only sent to the board's own server to test it.
export type EnvKeyStatus =
  | { present: false }
  | { present: true; length: number; ending: string; works: boolean; name?: string; error?: string };

export default function ConnectMoodle({ base, envKey }: { base: string; envKey: EnvKeyStatus }) {
  const passport = useMemo(() => Math.random().toString(36).slice(2, 10), []);
  const launch = `${base}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${passport}&urlscheme=moodlemobile`;
  const [pasted, setPasted] = useState("");
  const [result, setResult] = useState<{ ok: boolean; name?: string; error?: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const token = useMemo(() => {
    const raw = (pasted.match(/token=([A-Za-z0-9+/=%]+)/)?.[1] ?? pasted.trim());
    if (!raw) return "";
    if (/^[a-f0-9]{32}$/i.test(raw)) return raw; // a plain key (e.g. from Moodle's Security keys page)
    try {
      const parts = atob(decodeURIComponent(raw)).split(":::");
      return parts[1] ?? "";
    } catch {
      return /^[a-f0-9]{32}$/i.test(raw) ? raw : "";
    }
  }, [pasted]);

  const test = async () => {
    setResult(null);
    const r = await fetch("/api/test-token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    setResult(await r.json());
  };

  return (
    <main>
      <h1>Connect Moodle</h1>
      <section className={envKey.present && envKey.works ? "card ok" : "card bad"}>
        <h3>Key saved in Vercel right now</h3>
        {!envKey.present && <p>None. Add MOODLE_TOKEN in Vercel, then redeploy.</p>}
        {envKey.present && envKey.works && <p>Working. Moodle says you are <strong>{envKey.name}</strong>. <a href="/">Back to board</a></p>}
        {envKey.present && !envKey.works && (
          <>
            <p>Not working: {envKey.error}</p>
            <p className="muted small">{envKey.length} characters, ending …{envKey.ending}
              {envKey.length !== 32 && " — a Moodle key is 32 characters, so extra text was probably pasted."}</p>
          </>
        )}
      </section>
      <p className="muted">To get a new key, use a laptop with Chrome or Edge.</p>
      <section className="card">
        <h3>1. Open the Moodle sign-in</h3>
        <p>Press <strong>F12</strong> to open developer tools and click the <strong>Console</strong> tab. Click the ⚙ (Console settings) and tick <strong>Preserve log</strong>, otherwise the line you need disappears when the page changes. Keep it open, then click:</p>
        <p><a href={launch}>Sign in to Moodle for Study Board</a></p>
        <p className="muted small">Sign in with UCL if asked. The page may go blank or offer to open the Moodle app. Cancel that.</p>
      </section>
      <section className="card">
        <h3>2. Copy the red line</h3>
        <p>In the Console you&apos;ll see a red line starting <code>Failed to launch &apos;moodlemobile://token=</code>. Right-click it, choose <strong>Copy</strong> (or Copy message), press the browser&apos;s Back button to return to this page, and paste it below. Not there? Check the Console filter is set to show Errors, then try step 1 again.</p>
        <textarea className="paste" rows={4} value={pasted} onChange={(e) => { setPasted(e.target.value); setResult(null); }} placeholder="Paste the whole red line here, or the 32-character key from Moodle → Preferences → Security keys" />
      </section>
      {pasted && (
        <section className="card">
          <h3>3. Your key</h3>
          {token ? (
            <>
              <p className="keybox">{token}</p>
              <p className="muted small">{token.length} characters, ending …{token.slice(-4)}. After you update Vercel and redeploy, the board should show the same ending.</p>
              <div className="row">
                <button className="rec" onClick={test}>Test it</button>
                <button className="rec" onClick={() => { navigator.clipboard.writeText(token); setCopied(true); }}>{copied ? "Copied" : "Copy key"}</button>
              </div>
              {result && (result.ok
                ? <>
                    <p>Works: Moodle says you are <strong>{result.name}</strong>.</p>
                    {envKey.present && envKey.ending === token.slice(-4)
                      ? (envKey.works ? <p>This is already the key in Vercel. All set.</p>
                        : <p className="error">Vercel has this same key but it was rejected when the page loaded. Reload this page; if it persists, the key was reset after you copied it.</p>)
                      : <p className="error"><strong>Vercel has a different key{envKey.present ? ` (ending …${envKey.ending})` : ""}.</strong> Click Copy key, then in Vercel open MOODLE_TOKEN, paste into Value, click Save, then Deployments → ⋯ → Redeploy. Come back and reload this page: the box at the top should turn green.</p>}
                  </>
                : <p className="error">Didn&apos;t work: {result.error}</p>)}
            </>
          ) : <p className="error">I couldn&apos;t find a key in that. Make sure you copied the whole red line.</p>}
        </section>
      )}
      <p><a href="/">Back to board</a></p>
    </main>
  );
}
