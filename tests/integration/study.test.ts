// Integration test: study-page loader, file-text sync and search against a real Postgres.
// Synthetic TEST FIXTURES only. The test DROPS AND RECREATES the public schema of TEST_DATABASE_URL.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, readdirSync } from "fs";
import postgres from "postgres";

const TEST_DB = process.env.TEST_DATABASE_URL;
vi.mock("../../lib/slides", () => ({ extractPages: vi.fn(async (_u: string, name: string) => { if (name === "bad.pdf") throw new Error("broken"); return ["Budget line slope is the price ratio\u0000", "", "Unrelated page"]; }) }));

const BANK = `@@ SOCS0030 | Budget lines
G: First line
- a bullet
Q: What is the slope?
+ -p1/p2
- p1
- p2
> Price ratio.
W: Explain it.
> Because
> of prices.`;

describe.skipIf(!TEST_DB)("study pages", () => {
  beforeAll(async () => {
    const admin = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await admin.unsafe("drop schema if exists public cascade; create schema public;");
    for (const f of readdirSync("db/migrations").filter((x) => x.endsWith(".sql")).sort()) await admin.unsafe(readFileSync(`db/migrations/${f}`, "utf8"));
    await admin`insert into modules (code, name) values ('SOCS0030', 'FIXTURE')`;
    await admin`insert into subtopics (module_code, main_topic, subtopic, description, week) values ('SOCS0030', 'Week 1: FIXTURE', 'Budget lines', 'slope and price ratio', '')`;
    for (const f of ["good.pdf", "bad.pdf"]) await admin`insert into resources (moodle_key, module_code, week, cm_id, modname, item_name, filename, fileurl) values (${f}, 'SOCS0030', 1, 1, 'resource', 'FIXTURE slides', ${f}, ${`https://x/${f}`})`;
    await admin.end();
    process.env.DATABASE_URL = TEST_DB;
  });
  afterAll(async () => { const { db } = await import("../../lib/db"); await db().end(); });

  it("loads questions, re-loads without duplicates, and rejects bad ones", async () => {
    const { db } = await import("../../lib/db");
    for (let i = 0; i < 2; i++) expect((await db()`select * from import_practice(${BANK})`)[0]).toMatchObject({ subtopics: 1, questions: 2 });
    const qs = await db()`select * from practice_questions order by sort`;
    expect(qs).toHaveLength(2);
    expect(qs[0].options[qs[0].answer]).toBe("-p1/p2");
    expect(qs[1].explanation).toBe("Because\nof prices.");
    expect((await db()`select body from subtopic_guides`)[0].body).toBe("First line\n- a bullet");
    await expect(db()`select * from import_practice('@@ SOCS0030 | Nope')`).rejects.toThrow(/No subtopic/);
    await expect(db()`select * from import_practice(${"@@ SOCS0030 | Budget lines\nQ: x\n- a\n- b\n- c\n> y"})`).rejects.toThrow(/one right/);
  });

  it("reads files once, retries failures, and finds the matching slide", async () => {
    const { syncTexts, pendingTexts } = await import("../../lib/sync/text-sync");
    const { studyList, studyTopic, studyTest } = await import("../../lib/study");
    expect(await syncTexts(Date.now() + 60000)).toEqual({ read: 1, failed: 1, left: 0 });
    expect(await pendingTexts()).toBe(1);
    await syncTexts(Date.now() + 60000); await syncTexts(Date.now() + 60000);
    expect(await pendingTexts()).toBe(0);
    const [row] = (await studyList()).subtopics;
    const t = await studyTopic(row.id);
    expect(t!.slides.map((s) => s.page)).toEqual([1]);
    expect(t!.questions).toHaveLength(2);
    const { recordAttempt } = await import("../../lib/mastery");
    await recordAttempt({ module: "SOCS0030", itemType: "quiz", itemRef: `bank:${t!.questions[0].id}`, correct: false, question: "What is the slope?" });
    await recordAttempt({ module: "SOCS0030", itemType: "quiz", itemRef: `bank:${t!.questions[0].id}`, correct: true });
    expect((await studyList()).subtopics[0]).toMatchObject({ questions: 2, tried: 1, right: 1 });
    expect(await studyTest("SOCS0030", null, 5)).toHaveLength(2);
  });
});
