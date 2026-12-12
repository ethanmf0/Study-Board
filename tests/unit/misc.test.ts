import { describe, it, expect } from "vitest";
import { redact } from "@/lib/log";
import { parseIcs } from "@/lib/ics";
import { moduleCodeOf, studentProfile } from "@/lib/student-profile";

describe("redact", () => {
  it("strips tokens and keys", () => {
    const s = redact("GET /webservice/rest/server.php?wstoken=0123456789abcdef0123456789abcdef&x=1 Bearer abc.def sk-ant-api03-XYZ sbk_0123456789abcdef0123");
    expect(s).not.toMatch(/0123456789abcdef0123456789abcdef|abc\.def|sk-ant-api03|sbk_0123/);
    expect(s).toContain("wstoken=[redacted]");
  });
});

describe("parseIcs", () => {
  it("parses events with escaped text (fixture)", () => {
    const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:fixture-1", "DTSTART:20261214T100000Z", "DTEND:20261214T110000Z",
      "SUMMARY:MATH0045 Lecture\; Matrices", "LOCATION:Fixture Room\\, Building", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const [e] = parseIcs(ics);
    expect(e.uid).toBe("fixture-1");
    expect(e.summary).toBe("MATH0045 Lecture; Matrices");
    expect(e.location).toBe("Fixture Room, Building");
    expect(e.start.toISOString()).toBe("2026-12-14T10:00:00.000Z");
  });
});

describe("student profile", () => {
  it("maps only the four modules", () => {
    expect(moduleCodeOf("MATH0045_2627", "Calculus and Linear Algebra")).toBe("MATH0045");
    expect(moduleCodeOf("SOCS0024", "")).toBe("SOCS0024");
    expect(moduleCodeOf("ECON0013", "Microeconomics")).toBeNull();
  });
  it("includes the background in the profile", () => {
    expect(studentProfile("A-level Maths: A")).toContain("A-level Maths: A");
  });
});
