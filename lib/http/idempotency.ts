import { createHash } from "node:crypto";

/** docs/PRD.md's non-functional requirements: key + response stored in Postgres 24h. */
export const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000;

/** A stable, BigInt-safe hash of a request body, to detect an Idempotency-Key reused with a different body. */
export function hashRequestBody(body: unknown): string {
  const json = JSON.stringify(body, (_key, val) => (typeof val === "bigint" ? val.toString() : val));
  return createHash("sha256").update(json).digest("hex");
}
