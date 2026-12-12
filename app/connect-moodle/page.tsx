import ConnectMoodle, { type EnvKeyStatus } from "@/components/ConnectMoodle";
import { call } from "@/lib/moodle";

export const dynamic = "force-dynamic";

// Checks the key saved in Vercel right now, without ever sending it to the browser.
async function envKeyStatus(): Promise<EnvKeyStatus> {
  const t = process.env.MOODLE_TOKEN?.trim() ?? "";
  if (!t) return { present: false };
  const info = { present: true as const, length: t.length, ending: t.slice(-4) };
  try {
    const site = await call<{ fullname: string }>("core_webservice_get_site_info");
    return { ...info, works: true, name: site.fullname };
  } catch (e) {
    return { ...info, works: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export default async function Page() {
  const base = (process.env.MOODLE_BASE_URL ?? "https://moodle.ucl.ac.uk").replace(/\/$/, "");
  return <ConnectMoodle base={base} envKey={await envKeyStatus()} />;
}
