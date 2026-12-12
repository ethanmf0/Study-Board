// Integration test: topic-sheet sync against a real Postgres, with Google's APIs replaced by a
// stubbed fetch. All rows are synthetic TEST FIXTURES.
// Run: TEST_DATABASE_URL=postgres://postgres@localhost:5433/studyboard_test npm run test:integration
// The test DROPS AND RECREATES the public schema of that database. Use a throwaway database only.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { generateKeyPairSync } from "node:crypto";
import postgres from "postgres";

const TEST_DB = process.env.TEST_DATABASE_URL;
const HEAD = ["Main Topic", "Subtopic", "Description", "Mastery Level", "Mastery Status", "Last Reviewed", "Evidence / Notes"];
let tab: string[][] = [];

describe.skipIf(!TEST_DB)("topic sheet sync", () => {
  beforeAll(async () => {
    const admin = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await admin.unsafe("drop schema if exists public cascade; create schema public;");
    for (const f of readdirSync("db/migrations").filter((x) => x.endsWith(".sql")).sort()) await admin.unsafe(readFileSync(`db/migrations/${f}`, "utf8"));
    await admin.end();
    process.env.DATABASE_URL = TEST_DB;
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "fixture@x.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
    process.env.SUBTOPIC_SHEET_ID = "fixture-sheet";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.startsWith("https://oauth2.googleapis.com/")) return json({ access_token: "t" });
      if (url.includes("?fields=")) return json({ sheets: [{ properties: { title: "MATHS0045" } }] });
      return json({ valueRanges: [{ values: tab }] });
    }));
  });
  afterAll(async () => { vi.unstubAllGlobals(); const { db } = await import("../../lib/db"); await db().end(); });

  it("mirrors the sheet, records level changes and drops removed rows", async () => {
    const { syncSheet } = await import("../../lib/sync/sheet-sync");
    const { db } = await import("../../lib/db");
    tab = [HEAD, ["FIXTURE A", "One", "", "1", "Unfamiliar"], ["FIXTURE A", "Two", "", "2", "Beginner"]];
    const first = await syncSheet("manual");
    expect(first).toMatchObject({ status: "ok" });
    expect((await db()`select subtopic, level from subtopics where module_code = 'MATH0045' order by sort`).map((r) => [r.subtopic, r.level]))
      .toEqual([["One", 1], ["Two", 2]]);

    tab = [HEAD, ["FIXTURE A", "One", "", "3", "Developing"]];
    const r = await syncSheet("manual");
    expect(r.status).toBe("ok");
    expect((await db()`select subtopic, level from subtopics`).map((x) => [x.subtopic, x.level])).toEqual([["One", 3]]);
    expect((await db()`select level from subtopic_history where subtopic = 'One' order by id`).map((x) => x.level)).toEqual([1, 3]);

    // An empty tab never wipes existing rows.
    tab = [];
    await syncSheet("manual");
    expect((await db()`select count(*)::int as n from subtopics`)[0].n).toBe(1);
  });
});
