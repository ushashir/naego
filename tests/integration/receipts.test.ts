import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { createFund } from "@/lib/funds/funds";
import { createContributor } from "@/lib/funds/contributors";
import { createTransaction, setTransactionReceipt } from "@/lib/funds/transactions";
import { receiptKey } from "@/lib/blob";
import type { CreateFundInput } from "@/lib/schemas/fund";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}
function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const baseFundInput: CreateFundInput = { name: "Test Fund", currency: "NGN", style: "PooledSavings", startDate: "2026-01-01" };

describe("transaction receipts", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;
  let fundId: string;
  let contributorId: string;
  let transactionId: string;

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
    transactionId = (
      await withActor(admin.id, () =>
        createTransaction(
          db,
          adminSession,
          fundId,
          { type: "Contribution", amount: 10_000_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId },
          null,
        ),
      )
    ).id;
  });

  it("builds a stable, filesystem-safe key scoped to the fund and transaction", () => {
    const key = receiptKey(fundId, transactionId, "my receipt (1).pdf");
    expect(key.startsWith(`receipts/${fundId}/${transactionId}/`)).toBe(true);
    expect(key).not.toMatch(/[ ()]/);
  });

  it("sets and clears a transaction's attachmentKey, recording each as an audit row", async () => {
    const key = receiptKey(fundId, transactionId, "receipt.pdf");
    const withReceipt = await withActor(admin.id, () => setTransactionReceipt(db, adminSession, fundId, transactionId, key));
    expect(withReceipt.attachmentKey).toBe(key);

    const cleared = await withActor(admin.id, () => setTransactionReceipt(db, adminSession, fundId, transactionId, null));
    expect(cleared.attachmentKey).toBeNull();

    const rows = await db.auditLog.findMany({ where: { entityId: transactionId, action: "Transaction.update" } });
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });
});
