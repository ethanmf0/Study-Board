import { describe, it, expect } from "vitest";
import { planDay, freeBlocks, londonTime, londonDate, type PlanInput } from "@/lib/planner";
import { suggestLevel } from "@/lib/mastery";

describe("London time", () => {
  it("handles GMT and BST", () => {
    expect(londonTime(new Date("2026-12-14T12:00:00Z"), "09:00").toISOString()).toBe("2026-12-14T09:00:00.000Z");
    expect(londonTime(new Date("2026-06-15T12:00:00Z"), "09:00").toISOString()).toBe("2026-06-15T08:00:00.000Z");
    expect(londonDate(new Date("2026-06-15T23:30:00Z"))).toBe("2026-06-16");
  });
});

describe("freeBlocks", () => {
  it("removes classes plus a 10-minute buffer", () => {
    const day = new Date("2026-12-14T12:00:00Z");
    const b = freeBlocks(day, [{ start: londonTime(day, "11:00"), end: londonTime(day, "13:00"), title: "Lecture" }], "09:00", "17:00");
    expect(b.map((x) => [x.start.toISOString().slice(11, 16), x.end.toISOString().slice(11, 16)])).toEqual([["09:00", "10:50"], ["13:10", "17:00"]]);
  });
});

// TEST FIXTURES ONLY: synthetic deadlines/topics, not real UCL data.
function input(over: Partial<PlanInput> = {}): PlanInput {
  const day = new Date("2026-12-14T08:00:00Z");
  return {
    day, now: londonTime(day, "08:00"), busy: [], readings: [], lectures: [], seminars: [], weaknessCounts: {}, studyDay: false,
    deadlines: [{ id: 1, title: "Fixture problem set", module: "MATH0045", due: new Date("2026-12-16T12:00:00Z"), startBy: new Date("2026-12-12T12:00:00Z"), status: "open", weighting: 10, kind: "assignment" }],
    topics: [{ id: 7, name: "Fixture topic", module: "SOCS0030", status: "not_understood", theory: "unassessed", problem: "unassessed", lastReviewed: null, quantitative: true, lectureId: "SOCS0030-lecture-1" }],
    ...over,
  };
}

describe("planDay", () => {
  it("puts the urgent deadline first, stays within capacity and avoids busy time", () => {
    const busy = [{ start: londonTime(new Date("2026-12-14T12:00:00Z"), "09:00"), end: londonTime(new Date("2026-12-14T12:00:00Z"), "18:00"), title: "Classes" }];
    const p = planDay(input({ busy }));
    expect(p.tasks.length).toBeGreaterThan(0);
    expect(p.tasks[0].module).toBe("MATH0045");
    expect(p.tasks.reduce((a, t) => a + t.minutes, 0)).toBeLessThanOrEqual(p.capacity);
    for (const t of p.tasks) if (t.start) expect(t.start >= "18:10").toBe(true);
    expect(p.tasks.length).toBeLessThanOrEqual(7);
  });
  it("includes weak topics with a reason", () => {
    const p = planDay(input({ deadlines: [] }));
    const t = p.tasks.find((x) => x.module === "SOCS0030");
    expect(t?.why).toBeTruthy();
  });
  it("plans nothing when the day is full", () => {
    const d = new Date("2026-12-14T12:00:00Z");
    const p = planDay(input({ busy: [{ start: londonTime(d, "07:00"), end: londonTime(d, "23:00"), title: "All day" }] }));
    expect(p.tasks.filter((t) => t.start).length).toBe(0);
  });
});

describe("suggestLevel", () => {
  it("needs enough evidence and never jumps to strong in one sitting", () => {
    expect(suggestLevel(3, 4, 1)).toBeNull();
    expect(suggestLevel(10, 10, 1)).toBe("competent");
    expect(suggestLevel(10, 10, 2)).toBe("strong");
    expect(suggestLevel(6, 10, 1)).toBe("developing");
    expect(suggestLevel(2, 10, 1)).toBe("not_understood");
  });
});
