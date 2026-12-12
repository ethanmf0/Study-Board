// PostgreSQL access. One pooled client per server instance.
// Works with Supabase (use the SESSION pooler URL, port 5432 on the pooler host), Neon, or any Postgres.
// Supabase's transaction pooler (port 6543) can stall on pipelined queries from this driver, so avoid it.
// When DATABASE_URL is not set the app still runs in "live" mode (like the original), and
// features that need storage say so instead of failing.
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;
const g = globalThis as unknown as { __sbSql?: Sql };

export const hasDb = () => !!process.env.DATABASE_URL?.trim();

export function db(): Sql {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new DbMissing();
  if (!g.__sbSql) {
    g.__sbSql = postgres(url, {
      max: Number(process.env.DATABASE_POOL_MAX ?? 3),
      idle_timeout: 20,
      connect_timeout: 15,
      prepare: false, // safe with every pooler mode
      onnotice: () => {},
      types: { bigint: postgres.BigInt },
      transform: { undefined: null },
    });
  }
  return g.__sbSql;
}

export class DbMissing extends Error {
  constructor() {
    super("DATABASE_URL is not set: progress, sync history and generated notes need a database. See docs/SETUP.md.");
  }
}

/** Run fn with the database if configured, else return fallback. */
export async function withDb<T>(fn: (sql: Sql) => Promise<T>, fallback: T): Promise<T> {
  if (!hasDb()) return fallback;
  return fn(db());
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  if (!hasDb()) return fallback;
  const rows = await db()`select value from settings where key = ${key}`;
  return rows.length ? (rows[0].value as T) : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db()`insert into settings (key, value, updated_at) values (${key}, ${db().json(value as never)}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
}

/** JSON-safe rows: bigint -> number, Date -> ISO string. */
export function plain<T>(rows: unknown): T {
  return JSON.parse(JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? Number(v) : v))) as T;
}
