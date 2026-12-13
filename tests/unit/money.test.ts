import { describe, it, expect } from "vitest";
import { parseMoneyInput, parseMoneyShortcut, formatKobo, koboToJson, koboFromJson } from "@/lib/money";

describe("parseMoneyInput", () => {
  it("parses a whole naira amount into kobo", () => {
    expect(parseMoneyInput("1500")).toBe(150_000n);
  });

  it("parses a decimal amount, padding a single decimal digit", () => {
    expect(parseMoneyInput("1500.5")).toBe(150_050n);
    expect(parseMoneyInput("1500.50")).toBe(150_050n);
  });

  it("strips thousands separators", () => {
    expect(parseMoneyInput("1,500,000")).toBe(150_000_000n);
  });

  it("rejects more than two decimal places, letters, or negatives", () => {
    expect(parseMoneyInput("1500.555")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
    expect(parseMoneyInput("-100")).toBeNull();
  });
});

describe("parseMoneyShortcut", () => {
  it('parses "100k" as 100,000 naira', () => {
    expect(parseMoneyShortcut("100k")).toBe(10_000_000n);
  });

  it('parses "1.5m" as 1,500,000 naira', () => {
    expect(parseMoneyShortcut("1.5m")).toBe(150_000_000n);
  });

  it("is case-insensitive and tolerates a space before the suffix", () => {
    expect(parseMoneyShortcut("100K")).toBe(10_000_000n);
    expect(parseMoneyShortcut("2 M")).toBe(200_000_000n);
  });

  it("falls back to plain parsing when there's no suffix", () => {
    expect(parseMoneyShortcut("1500.50")).toBe(150_050n);
  });

  it("falls back to null for garbage input", () => {
    expect(parseMoneyShortcut("not money")).toBeNull();
  });
});

describe("formatKobo", () => {
  it("formats a positive kobo amount as NGN currency", () => {
    expect(formatKobo(150_050n)).toBe("₦1,500.50");
  });

  it("formats a negative amount with a leading minus", () => {
    expect(formatKobo(-150_000n)).toBe("-₦1,500.00");
  });
});

describe("kobo JSON round-trip", () => {
  it("round-trips through koboToJson/koboFromJson", () => {
    expect(koboFromJson(koboToJson(123_456_789n))).toBe(123_456_789n);
  });

  it("rejects a non-integer or negative string", () => {
    expect(() => koboFromJson("12.5")).toThrow();
    expect(() => koboFromJson("-5")).toThrow();
  });
});
