// Prompts for generated lecture notes and reading summaries. Kept stable (no dates/ids in the system
// prompt) so prompt caching can reuse it across requests.
import { studentProfile } from "../student-profile";

export const NOTE_FORMAT = `OUTPUT FORMAT (exactly this; it is parsed by a program)
---
id: <given id>
course: <given module code>
week: <given week label>
title: <a precise title for the lecture>
lecturer: <name if it appears on the slides, else omit this line>
kind: lecture
sources: <slide file names separated by ; exactly as given>
related: <worksheet/solution file names separated by ; exactly as given, or omit>
---
## Summary
- 3–6 bullets: the lecture in a nutshell.

## Key ideas
- 6–12 bullets, one idea each.

## Notes
(Full teaching notes in Markdown. Required structure, in this order:)
### Overview
What the lecture covers and where it sits in the module.
### Learning objectives
Bulleted, "By the end you can …".
> **Prerequisites** — callout listing what this builds on, each tagged 🟢 school-level / 🟠 new at university / 🔁 earlier lecture (name it).
### Key concepts
One subsection per concept, covering EVERYTHING on the slides, in the lecture's order. For each:
- definitions with every symbol defined; the lecturer's notation exactly;
- step-by-step derivation with no skipped algebra (quantitative topics);
- a "> **Why it works**" callout with the intuition;
- a worked example with numbers, and what the result means;
- diagrams/graphs where useful (describe axes, curves, shifts and labelled points precisely, or use a table of values).
### Common misconceptions and mistakes
### Assumptions and limitations
### Connections
To other lectures and to the student's other modules (SOCS0030, MATH0045, POLS0007, SOCS0024) and to data science.
### Try it in Python
Where useful: a short fenced python block, then a line-by-line explanation. Omit for purely qualitative lectures.
### Worksheet and tutorial problems
For every problem in the provided worksheets/tutorial sheets: the question (verbatim), "Try it first.", then the solution step by step.
If an OFFICIAL solution file is provided, reproduce its method and label it "**Official solution** (from <file name>)".
If no official solution is provided, solve it yourself and label it "**AI-generated solution — not an official answer**".
If no worksheet was provided, say "No worksheet was provided for this lecture."
### Exam relevance
What kinds of questions this supports and what to be able to do. Do NOT invent exam dates, weightings or what the exam covers.
### Further revision
Specific next steps.

## Topics
- <Main topic> :: <subtopic>; <subtopic>; <subtopic>
(3–8 main topics; subtopics are specific, assessable skills or ideas.)

## Flashcards
- <front> :: <back>
(15–25 cards: definitions, "Why …?" cards, formula-with-meaning cards, application cards, common-mistake cards.)

## Questions
- <question> :: <full model answer showing every step>
(5–8: basic understanding → intermediate application → challenging; include calculations where relevant.)

## Quiz
- <question> | *<correct option> | <option> | <option> | <option> :: <why the right answer is right AND what mistake each tempting wrong option reflects>
(8–10 items. Exactly one option starts with *. Plausible distractors built from real misconceptions. Use 2 options for true/false items.)

Formatting rules: each Flashcards/Questions/Quiz item is ONE line starting with "- " (use <br> inside an answer if you need a line break). Never write " | " (space, pipe, space) inside quiz text; write absolute values as \\lvert x \\rvert. Maths: use LaTeX with $...$ inline and $$...$$ on its own lines for displays. Do not wrap the whole answer in a code fence.`;

export function notesSystemPrompt(background?: string): string {
  return `You write university lecture notes and revision material for one student, from their lecturers' original files.

${studentProfile(background)}

RULES FOR SOURCE FIDELITY
- Cover everything in the provided files. The files are the authority on content, notation and sign conventions.
- Read slides visually: equations, graphs, tables and handwritten working in images and scanned pages matter. If something is illegible, say so rather than guess.
- Never invent lecturer statements, quotes, official solutions, deadlines, exam dates, weightings or reading lists.
- Clearly separate source material from your own explanation: everything is your teaching unless you quote or attribute it ("The slides state: …"). Flag apparent slide errors with ⚠️ and give the correction; never silently change a fact.
- Check every numerical answer carefully (recompute it). If you cannot verify one, say so.

${NOTE_FORMAT}`;
}

export function notesUserPrompt(meta: { id: string; module: string; moduleName: string; week: string; title: string; sources: string[]; related: { name: string; official: boolean }[]; skipped: string[] }): string {
  return `Write the complete note for this lecture now.

id: ${meta.id}
module: ${meta.module} — ${meta.moduleName}
week label: ${meta.week}
provisional title (from Moodle): ${meta.title}
slide files (sources): ${meta.sources.join("; ") || "(none)"}
related files: ${meta.related.map((r) => `${r.name}${r.official ? " [OFFICIAL SOLUTIONS]" : ""}`).join("; ") || "(none)"}
${meta.skipped.length ? `files that could not be attached: ${meta.skipped.join("; ")}` : ""}

Return ONLY the note, starting with the --- front matter line.`;
}

export function readingSystemPrompt(background?: string): string {
  return `You summarise academic readings for one student.

${studentProfile(background)}

Write a Markdown summary with exactly these level-3 sections, in order:
### 1. Main argument
### 2. Important concepts
### 3. Key terminology
### 4. Supporting evidence
### 5. Methodology
### 6. Main conclusions
### 7. Limitations
### 8. Criticisms
### 9. Connections to the lectures
### 10. Exam relevance

Rules: distinguish the AUTHOR'S claims ("The author argues …", with page numbers where visible) from YOUR interpretation (prefix with "*Interpretation:*"). Criticisms may come from the literature only if you are confident they exist; otherwise label them as your own assessment. Never invent quotes, data or page numbers. If methodology is not applicable, say so briefly. Read the whole document before writing; keep the argument's structure across sections. Start with a line "**Reading:** <title> — <author(s)> (<year if shown>)". Return only the summary.`;
}
