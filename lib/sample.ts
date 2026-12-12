import type { BoardData } from "./board";

const DAY = 86400000;
const at = (days: number, hour = 12) => {
  const d = new Date(Date.now() + days * DAY);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

// Shown when MOODLE_TOKEN is not set, so the board can be previewed safely.
export function sampleBoard(): BoardData {
  const deadline = (title: string, course: string, inDays: number) => ({
    title, course, due: at(inDays, 14), startBy: at(inDays - 10, 9),
    bookOfficeHours: [at(inDays - 14, 9), at(inDays - 7, 9)],
    url: undefined, instructions: "Sample instructions. Your real assignment brief from Moodle appears here.",
  });
  return {
    demo: true,
    name: "Sample Student",
    generatedAt: new Date().toISOString(),
    studyDays: (process.env.STUDY_DAYS ?? "Tue,Thu,Sun").split(","),
    modules: [
      { id: 1, code: "ECON0013", name: "Microeconomics" },
      { id: 2, code: "POLS0021", name: "Comparative Politics" },
      { id: 3, code: "STAT0002", name: "Introduction to Probability" },
    ],
    deadlines: [
      deadline("Essay 1: Carbon taxes and fairness", "ECON0013", 12),
      deadline("Problem set 4", "STAT0002", 19),
      deadline("Portfolio of critical responses", "POLS0021", 26),
    ],
    seminars: [
      { start: at(1, 9), end: at(1, 10), title: "POLS0021 Seminar Group 3", location: "Christopher Ingold G21", detail: "Tutor: Dr Sample" },
      { start: at(3, 11), end: at(3, 12), title: "ECON0013 Tutorial", location: "Drayton House B03", detail: "" },
    ],
    readings: [
      { course: "POLS0021", section: "Week 7: Protest movements", name: "Seminar reading: The Yellow Vests", kind: "resource", instructions: "Read pages 1-24 and prepare one question for discussion.", updated: at(-2) },
      { course: "ECON0013", section: "Week 7: Externalities", name: "Lecture 7 slides", kind: "resource", instructions: "", updated: at(-3) },
    ],
    grades: [
      { course: "ECON0013", grade: "68.0 %", percent: 68 },
      { course: "STAT0002", grade: "74.5 %", percent: 74.5 },
    ],
    errors: [],
  };
}
