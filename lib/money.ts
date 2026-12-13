/**
 * Money is always minor units (kobo) as BigInt (ADR 0003); this is the
 * one place that converts between that and the decimal strings a human
 * types or a JSON body carries. No float arithmetic on the amount
 * itself, only on the final display value in formatKobo, where
 * precision loss would just be a cosmetic rounding of something
 * already computed exactly.
 */

/** Parses a plain decimal major-unit string ("1500", "1,500.5") into kobo. Returns null if invalid. */
export function parseMoneyInput(input: string): bigint | null {
  const trimmed = input.trim().replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const [, intPart = "0", fracPart = ""] = match;
  return BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, "0"));
}

/** Formats kobo as a locale currency string for display, e.g. 150050n, "NGN" -> "₦1,500.50". */
export function formatKobo(kobo: bigint, currency = "NGN"): string {
  const sign = kobo < 0n ? "-" : "";
  const abs = kobo < 0n ? -kobo : kobo;
  const major = abs / 100n;
  const minor = abs % 100n;
  const amount = Number(`${major}.${minor.toString().padStart(2, "0")}`);
  return sign + new Intl.NumberFormat("en-NG", { style: "currency", currency }).format(amount);
}

/** Kobo as a JSON string: BigInt doesn't serialize to JSON on its own. */
export function koboToJson(kobo: bigint): string {
  return kobo.toString();
}

/** Parses a kobo string from a JSON request body. Throws on anything but a plain non-negative integer string. */
export function koboFromJson(value: string): bigint {
  if (!/^\d+$/.test(value)) throw new Error(`Expected a kobo integer string, got "${value}"`);
  return BigInt(value);
}
