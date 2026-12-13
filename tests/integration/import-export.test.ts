import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { createFund } from "@/lib/funds/funds";
import { createContributor } from "@/lib/funds/contributors";
import { createTransaction } from "@/lib/funds/transactions";
import { previewImport, commitImport } from "@/lib/funds/import";
import { exportTransactionsCsv } from "@/lib/funds/export";
import { getAnalytics } from "@/lib/analytics/query";
import type { CreateFundInput } from "@/lib/schemas/fund";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}
function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const baseFundInput: CreateFundInput = { name: "Test Fund", currency: "NGN", style: "PooledSavings", startDate: "2026-01-01" };

describe("CSV import (TXN-6)", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;
  let fundId: string;
  let contributorId: string;

  beforeAll(() => {
    db = createExtendedTestClient();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: "x", role: "Admin" } });
    adminSession = session(admin.id, "Admin");
    const fund = await createFund(db, adminSession, baseFundInput);
    fundId = fund.id;
    contributorId = (await createContributor(db, adminSession, fundId, { displayName: "Usha", color: "#3b82f6" })).id;
  });

  const csvHeader = "type,valueDate,amount,contributorName,category,note";

  it("previews without writing anything, reporting row-level errors and duplicates", async () => {
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 10_000_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId },
        null,
      ),
    );

    const csv = [
      csvHeader,
      "Contribution,2026-01-15,100k,Usha,,", // duplicate of the existing transaction above
      "Contribution,2026-02-10,50k,Usha,,new row",
      "Contribution,2026-02-11,,Usha,,missing amount",
      "Withdrawal,2026-02-12,10k,,Groceries,ok withdrawal",
      "Contribution,2026-02-13,20k,Nobody,,unknown contributor",
    ].join("\n");

    const preview = await previewImport(db, adminSession, fundId, csv);
    expect(preview.rows).toHaveLength(5);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.errorCount).toBe(2);
    expect(preview.validCount).toBe(2);

    const total = await db.transaction.count({ where: { fundId } });
    expect(total).toBe(1); // only the one created before the preview
  });

  it("commits only the rows marked ok and not a duplicate", async () => {
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 10_000_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId },
        null,
      ),
    );

    const csv = [
      csvHeader,
      "Contribution,2026-01-15,100k,Usha,,", // duplicate
      "Contribution,2026-02-10,50k,Usha,,new row",
      "Contribution,2026-02-11,,Usha,,missing amount",
    ].join("\n");

    const result = await withActor(admin.id, () => commitImport(db, adminSession, fundId, csv));
    expect(result.inserted).toBe(1);

    const total = await db.transaction.count({ where: { fundId } });
    expect(total).toBe(2); // the original plus the one valid new row

    const added = await db.transaction.findFirst({ where: { fundId, valueDate: new Date("2026-02-10") } });
    expect(added?.amount).toBe(5_000_000n);
  });

  it("rejects a CSV missing a required column", async () => {
    await expect(previewImport(db, adminSession, fundId, "type,amount\nContribution,100k")).rejects.toThrow();
  });
});

describe("CSV export (RPT-1)", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;
  let fundId: string;
  let contributorId: string;

  beforeAll(() => {
    db = createExtendedTestClient();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: "x", role: "Admin" } });
    adminSession = session(admin.id, "Admin");
    const fund = await createFund(db, adminSession, baseFundInput);
    fundId = fund.id;
    contributorId = (await createContributor(db, adminSession, fundId, { displayName: "Usha", color: "#3b82f6" })).id;
  });

  it("produces a CSV whose amounts sum to the same totalContributed the analytics endpoint reports", async () => {
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 10_000_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId },
        null,
      ),
    );
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 50_000n, valueDate: "2026-02-10", dateApproximate: false, contributorId },
        null,
      ),
    );

    const csv = await exportTransactionsCsv(db, adminSession, fundId, {});
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("date,type,contributor,category,note,reference,amount,direction,runningBalance");

    const amountIndex = lines[0]!.split(",").indexOf("amount");
    const typeIndex = lines[0]!.split(",").indexOf("type");
    const csvTotal = lines
      .slice(1)
      .map((line) => line.split(","))
      .filter((cells) => cells[typeIndex] === "Contribution")
      .reduce((sum, cells) => sum + BigInt(cells[amountIndex]!), 0n);

    const analytics = await getAnalytics(db, adminSession, fundId, {});
    expect(csvTotal.toString()).toBe(analytics.kpis.totalContributed);
  });
});
