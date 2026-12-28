import { describe, it, expect } from "vitest";
import { docSections, docId, weekOf } from "../../lib/gdocs";

const p = (t: string, style = "NORMAL_TEXT", headingId?: string) => ({ paragraph: { paragraphStyle: { namedStyleType: style, headingId }, elements: [{ textRun: { content: `${t}\n` } }] } });

describe("Google Doc notes", () => {
  it("splits tabs and headings into linked sections", () => {
    const s = docSections({ tabs: [
      { tabProperties: { tabId: "t.0", title: "Week 3" }, documentTab: { body: { content: [p("intro"), p("Capital", "HEADING_1", "h.a"), p("three forms")] } } },
      { tabProperties: { tabId: "t.1", title: "Misc" }, documentTab: { body: { content: [p("Wk 5 gender", "HEADING_2", "h.b"), p("roles")] } } },
    ] }, "DOC");
    expect(s.map((x) => [x.title, x.week, x.body])).toEqual([["Week 3", 3, "intro"], ["Week 3 › Capital", 3, "three forms"], ["Misc › Wk 5 gender", 5, "roles"]]);
    expect(s[1].url).toBe("https://docs.google.com/document/d/DOC/edit?tab=t.0#heading=h.a");
  });
  it("reads ids and weeks", () => {
    expect(docId("https://docs.google.com/document/d/abcdefghijklmnopqrstuvwxyz/edit?tab=t.0")).toBe("abcdefghijklmnopqrstuvwxyz");
    expect(docId("nope")).toBeNull();
    expect(weekOf("Weekend reading")).toBeNull();
  });
});
