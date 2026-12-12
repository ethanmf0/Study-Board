import { verifyToken } from "@/lib/auth";

type SP = Record<string, string | undefined>;

export default async function Authorize({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const client = sp.client_id ? await verifyToken<{ ru: string[] }>(sp.client_id, "client") : null;
  const ok = client && sp.redirect_uri && client.ru.includes(sp.redirect_uri) && sp.code_challenge && sp.code_challenge_method === "S256";
  if (!ok) return <main className="login"><h1>Study Board</h1><p className="error">This sign-in link isn&apos;t valid. Try adding the connector again.</p></main>;
  return (
    <main className="login">
      <h1>Connect Claude</h1>
      <p className="muted">Claude wants to read your Study Board: deadlines, timetable, readings, marks and revision notes. Enter your board passcode to allow it.</p>
      <form method="post" action="/oauth/approve">
        {["client_id", "redirect_uri", "state", "code_challenge", "resource"].map((k) => (
          <input key={k} type="hidden" name={k} value={sp[k] ?? ""} />
        ))}
        <label htmlFor="passcode">Passcode</label>
        <input id="passcode" name="passcode" type="password" autoFocus required />
        {sp.wrong && <p className="error">That passcode didn&apos;t match.</p>}
        <button type="submit">Allow</button>
      </form>
    </main>
  );
}
