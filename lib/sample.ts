import type { BoardData } from "./board";

const DAY = 86400000;
const at = (days: number, hour = 12) => {
  const d = new Date(Date.now() + days * DAY);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

// SAMPLE DATA ONLY. Shown when neither a database nor MOODLE_TOKEN is configured, so the layout can be
// previewed. Every item is labelled SAMPLE and is never mixed with real data.
export function sampleBoard(): BoardData {
  const deadline = (title: string, course: string, inDays: number) => ({
    title, course, due: at(inDays, 14), startBy: at(inDays - 10, 9),
    bookOfficeHours: [at(inDays - 14, 9), at(inDays - 7, 9)],
    url: undefined, instructions: "Sample instructions. Your real assignment brief from Moodle appears here.",
  });
  return {
    mode: "sample",
    demo: true,
    name: "Sample Student",
    generatedAt: new Date().toISOString(),
    studyDays: (process.env.STUDY_DAYS ?? "Mon,Tue,Wed,Thu,Fri,Sat,Sun").split(","),
    modules: [
      { id: 1, code: "SOCS0030", name: "Introduction to Economics I" },
      { id: 2, code: "MATH0045", name: "Calculus and Linear Algebra" },
      { id: 3, code: "POLS0007", name: "Principles of Social Science Research" },
      { id: 4, code: "SOCS0024", name: "Introduction to Sociology" },
    ],
    deadlines: [
      deadline("SAMPLE — Problem set 1", "SOCS0030", 12),
      deadline("SAMPLE — Worksheet 4", "MATH0045", 19),
      deadline("SAMPLE — Research design proposal", "POLS0007", 26),
    ],
    seminars: [
      { start: at(1, 9), end: at(1, 10), title: "POLS0007 Seminar Group 3", location: "Christopher Ingold G21", detail: "Tutor: Dr Sample" },
      { start: at(3, 11), end: at(3, 12), title: "SOCS0030 Tutorial", location: "Drayton House B03", detail: "" },
    ],
    readings: [
      { course: "POLS0007", section: "Week 7 (sample)", name: "SAMPLE reading", kind: "resource", instructions: "Read pages 1-24 and prepare one question for discussion.", updated: at(-2) },
      { course: "SOCS0030", section: "Week 7 (sample)", name: "Lecture 7 slides", kind: "resource", instructions: "", updated: at(-3) },
    ],
    grades: [
      { course: "SOCS0030", grade: "68.0 %", percent: 68 },
      { course: "MATH0045", grade: "74.5 %", percent: 74.5 },
    ],
    errors: [],
  };
}
