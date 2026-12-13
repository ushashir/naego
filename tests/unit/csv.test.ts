import { describe, it, expect } from "vitest";
import { parseCsv, toCsvField, toCsvRow } from "@/lib/csv";

describe("parseCsv", () => {
  it("parses plain comma-separated rows", () => {
    expect(parseCsv("a,b,c\n1,2,3\n")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles a quoted field containing a comma", () => {
    expect(parseCsv('name,note\nUsha,"rent, October"\n')).toEqual([
      ["name", "note"],
      ["Usha", "rent, October"],
    ]);
  });

  it("handles an escaped quote inside a quoted field", () => {
    expect(parseCsv('note\n"she said ""hi"""\n')).toEqual([["note"], ['she said "hi"']]);
  });

  it("handles a quoted field containing a newline", () => {
    expect(parseCsv('note\n"line one\nline two"\n')).toEqual([["note"], ["line one\nline two"]]);
  });

  it("handles CRLF line endings", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("handles a file with no trailing newline", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("toCsvField / toCsvRow", () => {
  it("leaves a plain field unquoted", () => {
    expect(toCsvField("Contribution")).toBe("Contribution");
  });

  it("quotes a field containing a comma", () => {
    expect(toCsvField("rent, October")).toBe('"rent, October"');
  });

  it("doubles an internal quote and wraps the field", () => {
    expect(toCsvField('she said "hi"')).toBe('"she said ""hi"""');
  });

  it("round-trips a row through toCsvRow and parseCsv", () => {
    const row = ["2026-01-15", "Contribution", "Usha", "note, with comma", 'a "quoted" word'];
    const line = toCsvRow(row) + "\n";
    expect(parseCsv(line)).toEqual([row]);
  });
});
