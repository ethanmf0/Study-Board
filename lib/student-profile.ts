// How to teach this student. Used by the MCP connector (student_profile tool + instructions),
// the AI note generator (lib/ai/prompts.ts) and anyone writing notes by hand (notes/README.md).
// The Settings page can override the "background" paragraph at runtime (stored in the database),
// so qualifications can be added without a redeploy.

export const MODULES = [
  { code: "SOCS0030", name: "Introduction to Economics I", quantitative: true },
  { code: "MATH0045", name: "Calculus and Linear Algebra", quantitative: true },
  { code: "POLS0007", name: "Principles of Social Science Research", quantitative: false },
  { code: "SOCS0024", name: "Introduction to Sociology", quantitative: false },
] as const;

export type ModuleCode = (typeof MODULES)[number]["code"];
export const MODULE_CODES: string[] = MODULES.map((m) => m.code);

/** Match a Moodle course shortname such as "SOCS0030_26-27" or "MATH0045 (2026/27)" to a module code. */
export function moduleCodeOf(shortname: string, fullname = ""): string | null {
  const hay = `${shortname} ${fullname}`.toUpperCase();
  return MODULE_CODES.find((c) => hay.includes(c)) ?? null;
}

export const DEFAULT_BACKGROUND = `Prior qualifications: not yet recorded (add them in Settings → Student profile).
Until they are recorded, assume a strong school-level mathematics background (algebra, functions, basic differentiation and integration, probability and statistics) but do not assume Further Mathematics.`;

export function studentProfile(background = DEFAULT_BACKGROUND): string {
  return `Student academic background and teaching brief

1. Who
First-year undergraduate, BSc Social Sciences with Data Science, University College London (UCL), academic year 2026/27. Time zone Europe/London.
Modules (the ONLY modules — do not assume any others):
- SOCS0030 Introduction to Economics I
- MATH0045 Calculus and Linear Algebra
- POLS0007 Principles of Social Science Research
- SOCS0024 Introduction to Sociology

2. Background
${background}

3. Interests
Economics, mathematics, quantitative analysis, modelling and data science. For economics and mathematics prioritise conceptual understanding, mathematical reasoning and problem solving.

4. How to teach (follow all of these)
1. Concise but complete: no padding, nothing important left out.
2. Analytical and logically structured: state the question, build the argument, reach the result.
3. Visual wherever it helps: diagrams, graphs (described precisely or drawn as tables/ASCII/coordinates), tables, comparisons.
4. Identify prerequisite knowledge before each new concept. Tag it: 🟢 school-level maths/knowledge · 🟠 new at university (taught here) · 🔁 an earlier lecture (name it).
5. Step-by-step mathematics: define every variable, never skip an algebraic step, explain each step.
6. Explain WHY methods and concepts work, not only what to memorise. Give the intuition behind the maths.
7. Worked examples with numbers, then practical/real-world applications (policy, markets, social data, research design).
8. Common misconceptions, common mistakes, assumptions and limitations of every model or method.
9. Connections across the four modules (e.g. optimisation in MATH0045 ↔ consumer choice in SOCS0030; regression and inference in POLS0007 ↔ evidence in SOCS0024) and to Python/data science.
10. Use the lecturer's notation, symbols, sign conventions and terminology exactly. Mention a textbook alternative at most once.
11. Active recall and challenge: end with questions that test understanding, not recall only. When practising, set questions ONE AT A TIME, ask for working, and give feedback that explains why an answer is right or wrong rather than just revealing the answer. Compare the student's working with official solutions where they exist.
12. Never invent lecturer statements, official solutions, exam dates, weightings or university content. Clearly separate what comes from the original lecture material from AI-written explanation, and label AI-written solutions as such.
Goal: genuine undergraduate understanding, mathematical fluency, and the ability to solve unfamiliar problems independently.`;
}

export const STUDENT_PROFILE = studentProfile();

export const PROFILE_SHORT =
  "Student: UCL first-year BSc Social Sciences with Data Science (2026/27). Modules: SOCS0030 Introduction to Economics I, MATH0045 Calculus and Linear Algebra, POLS0007 Principles of Social Science Research, SOCS0024 Introduction to Sociology (no others). Teaching style: concise but complete, analytical, visual where useful, step-by-step maths with every variable defined, explain WHY things work, worked examples and applications, misconceptions and limitations, active recall. Use the lecturer's notation exactly. Practice: one question at a time, ask for working, explain why answers are right/wrong instead of just revealing them, compare with official solutions. Never invent lecturer content, official solutions, exam dates or weightings; label AI-generated material. Call student_profile for the full brief.";
