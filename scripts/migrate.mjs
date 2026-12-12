// Apply db/migrations/*.sql in order, once each. Usage: DATABASE_URL=... node scripts/migrate.mjs
// Runs automatically in `npm run vercel-build` when DATABASE_URL is set. Never drops data.
import { readdirSync, readFileSync } from "fs";
import postgres from "postgres";

const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
if (!url) {
  console.log("migrate: DATABASE_URL not set, skipping");
  process.exit(0);
}
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const dir = new URL("../db/migrations/", import.meta.url);
try {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name));
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const text = readFileSync(new URL(f, dir), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (name) values (${f})`;
    });
    console.log(`migrate: applied ${f}`);
  }
  console.log("migrate: up to date");
} catch (e) {
  console.error("migrate: failed:", e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
