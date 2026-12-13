import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runCleanup } from "@/lib/cron/cleanup";

describe("cron cleanup", () => {
  let db: PrismaClient;

  beforeAll(() => {
    db = createExtendedTestClient();
  });
  afterAll(async () => {
    await db.$disconnect();
  });
  beforeEach(async () => {
    await truncateAll();
  });

  it("deletes expired idempotency keys and leaves unexpired ones", async () => {
    const now = new Date("2026-06-15T00:00:00.000Z");
    const admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: "x", role: "Admin" } });
    await db.idempotencyKey.create({
      data: { key: "expired", userId: admin.id, requestHash: "x", responseJson: {}, expiresAt: new Date("2026-06-01T00:00:00.000Z") },
    });
    await db.idempotencyKey.create({
      data: { key: "fresh", userId: admin.id, requestHash: "x", responseJson: {}, expiresAt: new Date("2026-06-20T00:00:00.000Z") },
    });

    const result = await runCleanup(db, now);
    expect(result.expiredIdempotencyKeys).toBe(1);

    const remaining = await db.idempotencyKey.findMany();
    expect(remaining.map((k) => k.key)).toEqual(["fresh"]);
  });

  it("deletes sign-in attempts older than a day and leaves recent ones", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    await db.signInAttempt.create({ data: { ip: "1.1.1.1", attemptedAt: new Date("2026-06-13T00:00:00.000Z") } });
    await db.signInAttempt.create({ data: { ip: "2.2.2.2", attemptedAt: new Date("2026-06-15T11:59:00.000Z") } });

    const result = await runCleanup(db, now);
    expect(result.oldSignInAttempts).toBe(1);

    const remaining = await db.signInAttempt.findMany();
    expect(remaining.map((a) => a.ip)).toEqual(["2.2.2.2"]);
  });
});
