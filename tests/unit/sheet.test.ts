import { describe, it, expect, vi, afterEach } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { parseTab, moduleOfTab, sheetId, fetchSubtopicSheet } from "../../lib/sheet";

const HEAD = ["Main Topic", "Subtopic", "Description / Learning Objectives", "Mastery Level", "Mastery Status", "Last Reviewed", "Evidence / Notes", "Teaching Week"];

describe("topic sheet parsing", () => {
  it("maps tab names to module codes, tolerating MATHS0045", () => {
    expect(moduleOfTab("MATHS0045")).toBe("MATH0045");
    expect(moduleOfTab("SOCS0030")).toBe("SOCS0030");
    expect(moduleOfTab("SOCS0024")).toBe("SOCS0024");
    expect(moduleOfTab("Sheet1")).toBeNull();
  });

  it("skips section-header rows, reads levels 1-5 and de-duplicates names", () => {
    const rows = parseTab("MATH0045", [
      HEAD,
      ["Integration", "", "", "", "", "", "", "Week 3"],
      ["Integration", "By parts", "Apply Thm 2.2", "3", "Developing", "2026-11-01", "solid", "Week 3"],
      ["Integration", "By parts", "again", "9", "", "", "", ""],
      ["Integration", "Partial fractions", "", "", "", "", "", ""],
    ]);
    expect(rows.map((r) => r.subtopic)).toEqual(["By parts", "By parts (2)", "Partial fractions"]);
    expect(rows[0]).toMatchObject({ level: 3, status: "Developing", week: "Week 3", sort: 0, evidence: "solid" });
    expect(rows[1].level).toBeNull();
    expect(rows[2].level).toBeNull();
  });

  it("accepts a full sheet URL as the id", () => {
    process.env.SUBTOPIC_SHEET_ID = "https://docs.google.com/spreadsheets/d/1abcDEFghiJKLmnoPQRstuVWXyz012345/edit?gid=1#gid=1";
    expect(sheetId()).toBe("1abcDEFghiJKLmnoPQRstuVWXyz012345");
    delete process.env.SUBTOPIC_SHEET_ID;
  });
});

describe("fetchSubtopicSheet", () => {
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON; delete process.env.SUBTOPIC_SHEET_ID; });

  it("signs in with the service account and reads only module tabs", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "bot@x.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
    process.env.SUBTOPIC_SHEET_ID = "sheet123";
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(url);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        expect(String(init?.body)).toContain("jwt-bearer");
        return json({ access_token: "tok" });
      }
      expect((init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
      if (url.includes("?fields=")) return json({ sheets: [{ properties: { title: "POLS0007" } }, { properties: { title: "Notes" } }] });
      return json({ valueRanges: [{ values: [HEAD, ["Week 1", "Research questions", "", "1", "Unfamiliar", "", "", ""]] }] });
    }));
    const r = await fetchSubtopicSheet();
    expect(r.ignored).toEqual(["Notes"]);
    expect(r.tabs[0]).toMatchObject({ tab: "POLS0007", module: "POLS0007" });
    expect(r.tabs[0].rows[0]).toMatchObject({ subtopic: "Research questions", level: 1 });
    expect(calls).toHaveLength(3);
  });
});
