import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { createExtendedTestClient, truncateAll } from "./helpers";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { getAnalytics } from "@/lib/analytics/query";
import { seedAxaMansard, seedProvidus } from "@/prisma/seed";

/**
 * Runs the exact seed fixtures from prisma/seed.ts (now exported for
 * this purpose) against Testcontainers Postgres, then asserts the
 * acceptance numbers from docs/PRD.md section 10 and docs/TESTING.md
 * section 4: Axa's contributed/interest/core-pot/reconciliation-
 * difference figures, and Providus's closing balance.
 */
describe("analytics", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;

  beforeAll(() => {
    db = createExtendedTestClient();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: await hash("x"), role: "Admin" } });
    adminSession = { sub: admin.id, role: "Admin", mustChangePassword: false };
  });

  it("matches the seeded Axa Mansard acceptance numbers", async () => {
    await seedAxaMansard(db, admin.id);
    const fund = await db.fund.findFirstOrThrow({ where: { name: "Axa Mansard Savings" } });

    const result = await getAnalytics(db, adminSession, fund.id, {});

    expect(result.kpis.totalContributed).toBe("360100000"); // 3,601k naira in kobo
    expect(result.kpis.interestEarned).toBe("7400000"); // 74k
    expect(result.kpis.corePot).toBe("367500000"); // 3,675k
    expect(result.insights.some((i) => i.includes("differ by"))).toBe(true);

    const bunmi = result.contributors.find((c) => c.displayName === "Bunmi");
    const usha = result.contributors.find((c) => c.displayName === "Usha");
    expect(bunmi?.total).toBe("231100000"); // 2,311k
    expect(usha?.total).toBe("129000000"); // 1,290k
    expect(bunmi && Math.round(bunmi.sharePercent * 1000) / 10).toBeCloseTo(64.2, 1);

    const rentEarmark = result.earmarks.find((e) => e.name === "Usha's rent");
    expect(rentEarmark?.balance).toBe("37500000"); // 375k
  });

  it("matches the seeded Providus closing balance", async () => {
    await seedProvidus(db, admin.id);
    const fund = await db.fund.findFirstOrThrow({ where: { name: "Providus Bank Savings" } });

    const result = await getAnalytics(db, adminSession, fund.id, {});

    expect(result.kpis.corePot).toBe("2898000"); // ₦28,980.00
    expect(result.kpis.accountBalance).toBe("2898000");

    const byCategory = Object.fromEntries(result.byCategory.map((c) => [c.category, c.amount]));
    expect(byCategory.Food).toBe("440000"); // ₦4,400
    expect(result.kpis.openObligationsToFund).toBe("440000"); // the food refund obligation
  });

  it("scopes the response to one contributor when contributorId is given", async () => {
    await seedAxaMansard(db, admin.id);
    const fund = await db.fund.findFirstOrThrow({ where: { name: "Axa Mansard Savings" } });
    const bunmi = await db.contributor.findFirstOrThrow({ where: { fundId: fund.id, displayName: "Bunmi" } });

    const result = await getAnalytics(db, adminSession, fund.id, { contributorId: bunmi.id });

    expect(result.contributors).toHaveLength(1);
    expect(result.contributors[0]?.displayName).toBe("Bunmi");
    expect(result.paymentSizes.every((p) => p.contributorId === bunmi.id)).toBe(true);
    // KPIs stay fund-wide even when scoped to one contributor.
    expect(result.kpis.corePot).toBe("367500000");
  });
});
