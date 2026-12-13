import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { createExtendedTestClient, truncateAll } from "./helpers";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { getAnalytics } from "@/lib/analytics/query";

/**
 * docs/PRD.md section 9's performance budget: analytics under 300ms
 * p95 at 10,000 ledger entries. Generated fixture data, not the two
 * small demo funds, since those alone never reach that volume.
 */
describe("analytics performance", () => {
  let db: PrismaClient;

  beforeAll(() => {
    db = createExtendedTestClient();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it("stays well under 300ms at roughly 10,000 transactions", async () => {
    // Matches every other integration test file's own beforeEach: this
    // test can't assume it runs first (file order isn't guaranteed),
    // so it clears any state a prior file left behind rather than
    // relying on a hardcoded email being free.
    await truncateAll();
    const admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: await hash("x"), role: "Admin" } });
    const session: AccessTokenPayload = { sub: admin.id, role: "Admin", mustChangePassword: false };
    const fund = await db.fund.create({
      data: { name: "Volume Fund", style: "PooledSavings", startDate: new Date("2020-01-01"), createdBy: admin.id },
    });
    const contributors = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        db.contributor.create({ data: { fundId: fund.id, displayName: `Contributor ${i}`, color: "#3b82f6", createdBy: admin.id } }),
      ),
    );

    const ROW_COUNT = 10_000;
    const startDate = new Date("2020-01-01").getTime();
    const endDate = new Date("2026-12-01").getTime();
    const rows = Array.from({ length: ROW_COUNT }, (_, i) => {
      const valueDate = new Date(startDate + Math.random() * (endDate - startDate));
      valueDate.setUTCHours(0, 0, 0, 0);
      return {
        fundId: fund.id,
        type: "Contribution" as const,
        amount: BigInt(1_000 + (i % 5_000)),
        valueDate,
        contributorId: contributors[i % contributors.length]!.id,
        createdBy: admin.id,
      };
    });
    // createMany in batches: a single 10k-row INSERT is itself not what's
    // timed below and can be slow against Testcontainers' default resources.
    const BATCH = 1_000;
    for (let i = 0; i < rows.length; i += BATCH) {
      await db.transaction.createMany({ data: rows.slice(i, i + BATCH) });
    }

    const start = performance.now();
    const result = await getAnalytics(db, session, fund.id, {});
    const elapsed = performance.now() - start;

    expect(result.kpis.corePot).not.toBe("0");
    expect(elapsed).toBeLessThan(300);
  }, 30_000);
});
