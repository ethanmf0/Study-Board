# Revision notes: how to write them

One file per lecture: `notes/<id>.md`. Convert with:

    python3 -I scripts/notes2json.py LISTING_DIR notes/<id>.md

`LISTING_DIR` holds `<MODULE>.json` saved from `/api/read?module=<MODULE>`. The script writes `data/revision/<id>.json`; the build merges them. See `scripts/notes2json.py` for the file format (front matter plus `## Summary / Key ideas / Notes / Flashcards / Questions / Quiz`).

## Who the notes are for

Read `lib/student-profile.ts` first. In short: a first-year UCL BSc Social Sciences with Data Science student (SOCS0030, MATH0045, POLS0007, SOCS0024).

## Required structure of `## Notes`

1. **Prerequisites box.** Start with a `>` callout listing what the lecture builds on. Tag each item:
   - 🟢 A-level Maths
   - 🔵 A-level Further Maths
   - 🟠 new at university (taught here)
   - 🔁 an earlier lecture (give its title)
2. **The big picture.** Why the topic matters to an engineer and architect, and where it shows up in buildings, structures and design.
3. **One section per concept or slide problem, covering everything on the slides.** For each:
   - *What you already know*: link to the A-level version.
   - *What's new*: notation and terminology defined properly.
   - The derivation step by step, with no skipped algebra.
   - A `> **Why it works**` callout giving the intuition behind the maths.
   - A worked example with numbers and units, plus the physical meaning of the result.
4. **⚠️ Common mistakes and misconceptions.**
5. **Assumptions and limitations** of each model.
6. **Connections** across maths, engineering, architecture and computational design (MATLAB, Python, Rhino/Grasshopper).
7. **Try it in MATLAB or Python**, where useful. Use a fenced code block, then explain it line by line. Assume no advanced programming.
8. **Course notation, exactly:** copy symbols, subscripts, sign conventions and units as they appear on the slides. Mention a textbook alternative at most once, then use the lecturer's form.
9. **Practice problems:** include the module's worksheet and tutorial problems for that lecture, each with the question first, a "try it first" prompt, then the official solution worked step by step. Link the worksheet and solution files under `related`.
10. Where the slides have errors or typos, mark them with ⚠️ and give the correct version. Never silently change a fact.

## Flashcards, questions and quiz

- **Flashcards:** 15–25 per lecture. Mix definitions, "Why …?" cards, formula-with-meaning cards and common-mistake cards.
- **Questions:** 5–8 exam-style questions, with full model answers that show the steps.
- **Quiz:** 8–10 multiple choice. Use plausible distractors based on real misconceptions, and explain why the answer is right.
