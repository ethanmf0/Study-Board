# Lecture notes: format and standards

Notes reach the board in three ways. All use the same Markdown format.

1. **Automatic (AI batch).** When AI generation is enabled, the daily batch writes notes from the Moodle slides, worksheets and solutions and saves them to the database. The exact instructions are in `lib/ai/prompts.ts` (`NOTE_FORMAT`, `notesSystemPrompt`).
2. **Claude connector (MCP).** In a Claude chat with the Study Board connector, ask Claude to read a lecture (`lecture_inventory`, `read_lecture_file`) and save notes with `save_lecture_note`. Same format and quality checks.
3. **In this repository.** Write `notes/<id>.md`, convert it with `python3 -I scripts/notes2json.py LISTING_DIR notes/<id>.md`, and commit `data/revision/<id>.json`. `LISTING_DIR` holds `<MODULE>.json` saved from `/api/read?module=<MODULE>` (used to link file names to Moodle).

Lecture ids look like `MATH0045-lecture-3` or `SOCS0030-week-4`. Use the id the Lectures tab (or `lecture_inventory`) shows, so notes attach to the right lecture.

## Who the notes are for

Read `lib/student-profile.ts`. In short: a first-year UCL BSc Social Sciences with Data Science student taking SOCS0030 (Economics I), MATH0045 (Calculus and Linear Algebra), POLS0007 (Principles of Social Science Research) and SOCS0024 (Sociology). They want notes that are concise but complete, analytical, visual, step by step for maths, with worked examples and the reason *why* each idea holds. Their background (school qualifications) is set in Settings and added to the prompt.

## File format

```
---
id: MATH0045-lecture-3
course: MATH0045
week: Week 3
title: Matrix multiplication and inverses
lecturer: Name as on the slides (optional)
kind: lecture
sources: slide file; slide file
related: worksheet file; solutions file
---
## Summary
- 3–6 bullets
## Key ideas
- 6–12 bullets
## Notes
(full notes: structure below)
## Topics
- Topic :: subtopic; subtopic; subtopic
## Flashcards
- front :: back                                  (15–25)
## Questions
- exam-style question :: full model answer        (5–8)
## Quiz
- question | *correct | wrong | wrong :: why      (8–10; never use " | " inside text)
```

Maths uses LaTeX: `$...$` inline and `$$...$$` on its own lines. The board renders it with KaTeX.

## Required structure of `## Notes`

Overview → Learning objectives → Prerequisites callout (🟢 school level, 🟠 new at university, 🔁 earlier lecture) → Key concepts (one subsection per concept, everything on the slides, lecturer's notation, full derivations, a "Why it works" callout, a worked example) → Common misconceptions → Assumptions and limitations → Connections (other lectures, the other three modules, data science) → Try it in Python (where useful) → Worksheet and tutorial problems → Exam relevance → Further revision.

## Honesty rules

- **Official vs AI solutions.** Reproduce an official solution only from a provided solution file, labelled "**Official solution** (from <file>)". Anything else is labelled "**AI-generated solution — not an official answer**".
- **Never invent** lecturer statements, exam dates, weightings or exam scope. If the slides don't say it, the notes don't either.
- Slide errors are marked ⚠️ with the correction; facts are never silently changed.
- Readings: keep the author's claims separate from interpretation (see `readingSystemPrompt`).

## Quality gate

`lib/notes/parse.ts` (`validateNote`) rejects notes with Notes under 4,000 characters, fewer than 10 flashcards, 3 questions or 5 quiz items, or a malformed quiz. It warns below the targets above. Notes are re-flagged when Moodle replaces the slides they were written from.
