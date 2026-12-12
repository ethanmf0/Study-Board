import { describe, it, expect } from "vitest";
import { parseNote, validateNote, NoteFormatError } from "@/lib/notes/parse";

// TEST FIXTURE ONLY: a synthetic note in the authoring format, not real lecture content.
function fixture(n = { cards: 16, qs: 6, quiz: 8, notesLen: 4200 }) {
  const lines = ["---", "id: MATH0045-lecture-1", "course: MATH0045", "week: 1", "title: Test fixture lecture", "sources: lecture1.pdf", "---", "",
    "## Summary", "- Fixture summary point", "", "## Key ideas", "- Fixture idea", "", "## Notes", "x".repeat(n.notesLen), "",
    "## Topics", "- Vectors :: addition; scalar multiplication", "- Matrices", "", "## Flashcards"];
  for (let i = 0; i < n.cards; i++) lines.push(`- Term ${i} :: Definition ${i}`);
  lines.push("", "## Questions");
  for (let i = 0; i < n.qs; i++) lines.push(`- Question ${i}? :: Model answer ${i}`);
  lines.push("", "## Quiz");
  for (let i = 0; i < n.quiz; i++) lines.push(`- Q${i}? | *right | wrong a | wrong b :: because ${i}`);
  return lines.join("\n");
}

describe("parseNote", () => {
  it("parses all sections and keeps the correct quiz answer after shuffling", () => {
    const n = parseNote(fixture(), { "lecture1.pdf": "https://example.invalid/f.pdf" });
    expect(n.id).toBe("MATH0045-lecture-1");
    expect(n.flashcards).toHaveLength(16);
    expect(n.seminarQuestions[0]).toEqual({ question: "Question 0?", modelAnswer: "Model answer 0" });
    expect(n.topics).toEqual([{ name: "Vectors", subtopics: ["addition", "scalar multiplication"] }, { name: "Matrices", subtopics: [] }]);
    for (const q of n.quiz) expect(q.options[q.answer]).toBe("right");
    expect(n.sourceFiles?.[0]).toEqual({ name: "lecture1.pdf", file: "https://example.invalid/f.pdf" });
    expect(parseNote(fixture()).quiz.map((q) => q.options)).toEqual(n.quiz.map((q) => q.options)); // deterministic
  });
  it("rejects malformed notes", () => {
    expect(() => parseNote("no front matter")).toThrow(NoteFormatError);
    expect(() => parseNote(fixture().replace("*right", "right"))).toThrow(/marked \*/);
  });
});

describe("validateNote", () => {
  it("passes a complete note", () => {
    const v = validateNote(parseNote(fixture()));
    expect(v.ok).toBe(true);
    expect(v.problems).toEqual([]);
  });
  it("blocks thin notes", () => {
    const v = validateNote(parseNote(fixture({ cards: 4, qs: 1, quiz: 2, notesLen: 100 })));
    expect(v.ok).toBe(false);
    expect(v.problems.length).toBeGreaterThanOrEqual(4);
  });
});
