import { Logo } from "@/components/Shell";

export default async function Login({ searchParams }: { searchParams: Promise<{ wrong?: string }> }) {
  const { wrong } = await searchParams;
  return (
    <main className="login">
      <div className="login-brand"><Logo /><span>Study Board</span></div>
      <h1 className="wordmark">STUDY<span>BOARD</span></h1>
      <form method="post" action="/api/login">
        <label htmlFor="passcode">Passcode</label>
        <input id="passcode" name="passcode" type="password" autoComplete="current-password" autoFocus required />
        {wrong && <p className="error">That passcode didn&apos;t match.</p>}
        <button type="submit">Open</button>
      </form>
    </main>
  );
}
