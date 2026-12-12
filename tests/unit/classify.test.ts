import { describe, it, expect } from "vitest";
import { classify, parseWeek, parseLectureNo, groupLectures, stripHtml, type LibFile } from "@/lib/sync/classify";

describe("classify", () => {
  const c = (itemName: string, filename = "", modname = "resource", sectionName = "") => classify({ itemName, filename, modname, sectionName });
  it("recognises lecture slides", () => {
    expect(c("Lecture 3 slides", "L3_Consumer_Choice.pdf")).toBe("lecture");
    expect(c("Week 2", "matrices.pptx")).toBe("lecture");
  });
  it("separates worksheets from solutions", () => {
    expect(c("Problem Set 4", "ps4.pdf")).toBe("worksheet");
    expect(c("Problem Set 4 solutions", "ps4_solutions.pdf")).toBe("solution");
    expect(c("Mark scheme", "ms.pdf")).toBe("solution");
  });
  it("flags assessments, readings and admin", () => {
    expect(c("Essay 1 submission", "", "assign")).toBe("assessment");
    expect(c("Essential reading: Giddens chapter 1", "giddens.pdf")).toBe("reading");
    expect(c("Module handbook", "handbook.pdf")).toBe("admin");
    expect(classify({ itemName: "Reading list", modname: "url", url: "https://rl.talis.com/3/ucl/lists/abc" })).toBe("reading");
  });
});

describe("week and lecture numbers", () => {
  it("parses weeks", () => {
    expect(parseWeek("Week 3: Elasticity")).toBe(3);
    expect(parseWeek("Teaching week 10")).toBe(10);
    expect(parseWeek("Wk 7")).toBe(7);
    expect(parseWeek("Introduction")).toBeNull();
  });
  it("parses lecture numbers", () => {
    expect(parseLectureNo("Lecture 5 - Eigenvalues")).toBe(5);
    expect(parseLectureNo("", "L05_slides.pdf")).toBe(5);
    expect(parseLectureNo("Seminar")).toBeNull();
  });
});

describe("groupLectures", () => {
  const f = (id: number, category: LibFile["category"], itemName: string, filename: string, week: number | null, module = "MATH0045"): LibFile =>
    ({ id, module, week, category, itemName, filename, sectionName: week ? `Week ${week}` : "" });
  it("groups by lecture number and relates worksheets/solutions", () => {
    const g = groupLectures([
      f(1, "lecture", "Lecture 1 slides", "lecture1.pdf", 1),
      f(2, "lecture", "Lecture 1 handout", "lecture1_handout.pdf", 1),
      f(3, "lecture", "Lecture 2 slides", "lecture2.pdf", 2),
      f(4, "worksheet", "Problem sheet 1", "sheet.pdf", 1),
      f(5, "solution", "Lecture 2 solutions", "sol2.pdf", 2),
    ]);
    expect(g.map((x) => x.id)).toEqual(["MATH0045-lecture-1", "MATH0045-lecture-2"]);
    expect(g[0].resourceIds).toEqual([1, 2]);
    expect(g[0].relatedIds).toEqual([4]);
    expect(g[1].relatedIds).toEqual([5]);
  });
  it("falls back to week, then item", () => {
    const g = groupLectures([f(1, "lecture", "Elasticity", "elasticity.pptx", 4, "SOCS0030"), f(2, "lecture", "Intro to sociology", "intro.pptx", null, "SOCS0024")]);
    expect(g.map((x) => x.id).sort()).toEqual(["SOCS0024-item-intro-to-sociology", "SOCS0030-week-4"]);
  });
});

it("stripHtml", () => {
  expect(stripHtml("<p>Due <b>Friday</b>&nbsp;&amp; late</p><p>x</p>")).toBe("Due Friday & late\nx");
});

it("parses numbers glued to underscores and dashes", () => {
  expect(parseLectureNo("Lecture_07.pdf")).toBe(7);
  expect(parseWeek("week-3-slides.pptx")).toBe(3);
  expect(parseWeek("Midweek 3 survey")).toBeNull();
  expect(parseLectureNo("Select 3 options")).toBeNull();
});
