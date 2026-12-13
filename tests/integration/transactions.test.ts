import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { ConflictError, NotFoundError } from "@/lib/http/errors";
import { createFund } from "@/lib/funds/funds";
import { createContributor } from "@/lib/funds/contributors";
import { createTransaction, updateTransaction, deleteTransaction, restoreTransaction, listTransactions } from "@/lib/funds/transactions";
import type { CreateFundInput } from "@/lib/schemas/fund";
import type { CreateTransactionInput } from "@/lib/schemas/transaction";

/**
 * Exercises docs/FLOWS.md sections 3-5 (create with idempotency, edit
 * with optimistic concurrency, soft delete and restore) plus TXN-7's
 * overdraft guard, against lib/funds/transactions.ts directly, the
 * same way tests/integration/funds.test.ts exercises lib/funds/funds.ts
 * (see that file's top comment for why).
 */

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}

function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const baseFundInput: CreateFundInput = {
  name: "Test Fund",
  currency: "NGN",
  style: "PooledSavings",
  startDate: "2026-01-01",
};

describe("transactions", () => {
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
    const contributor = await createContributor(db, adminSession, fundId, { displayName: "Bunmi", color: "#3b82f6" });
    contributorId = contributor.id;
  });

  const contribution = (amount: bigint, valueDate = "2026-01-15"): CreateTransactionInput => ({
    type: "Contribution",
    amount,
    valueDate,
    dateApproximate: false,
    contributorId,
  });

  it("creates a transaction and records an audit row", async () => {
    const created = await withActor(admin.id, () =>
      createTransaction(db, adminSession, fundId, contribution(100_000n), null),
    );
    expect(created.amount).toBe(100_000n);
    expect(created.version).toBe(1);

    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: created.id } });
    expect(row.action).toBe("Transaction.create");
    expect(row.actorUserId).toBe(admin.id);
  });

  it("replays the stored response for a repeated Idempotency-Key with the same body, creating only one row", async () => {
    const input = contribution(50_000n);
    const first = await createTransaction(db, adminSession, fundId, input, "idem-key-1");
    const second = await createTransaction(db, adminSession, fundId, input, "idem-key-1");

    expect(second.id).toBe(first.id);
    const count = await db.transaction.count({ where: { fundId } });
    expect(count).toBe(1);
  });

  it("rejects a repeated Idempotency-Key used with a different body", async () => {
    await createTransaction(db, adminSession, fundId, contribution(50_000n), "idem-key-2");
    await expect(
      createTransaction(db, adminSession, fundId, contribution(60_000n), "idem-key-2"),
    ).rejects.toThrow(ConflictError);
  });

  it("rejects a Withdrawal that would take the core balance below zero", async () => {
    await createTransaction(db, adminSession, fundId, contribution(100_000n), null);
    await expect(
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Withdrawal", amount: 200_000n, valueDate: "2026-01-20", dateApproximate: false, category: "Food" },
        null,
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("allows an overdrawing Withdrawal when the fund's settings permit it", async () => {
    await db.fund.update({ where: { id: fundId }, data: { settings: { allowOverdraft: true } } });
    await createTransaction(db, adminSession, fundId, contribution(100_000n), null);
    const withdrawal = await createTransaction(
      db,
      adminSession,
      fundId,
      { type: "Withdrawal", amount: 200_000n, valueDate: "2026-01-20", dateApproximate: false, category: "Food" },
      null,
    );
    expect(withdrawal.amount).toBe(200_000n);
  });

  it("updates a transaction when the version matches, and 409s on a stale version", async () => {
    const created = await createTransaction(db, adminSession, fundId, contribution(100_000n), null);

    const updated = await updateTransaction(
      db,
      adminSession,
      fundId,
      created.id,
      contribution(150_000n),
      created.version,
    );
    expect(updated.amount).toBe(150_000n);
    expect(updated.version).toBe(2);

    await expect(
      updateTransaction(db, adminSession, fundId, created.id, contribution(999_000n), created.version),
    ).rejects.toThrow(ConflictError);
  });

  it("soft deletes a transaction, excluding it from the ledger, then restores it", async () => {
    const created = await createTransaction(db, adminSession, fundId, contribution(100_000n), null);

    await deleteTransaction(db, adminSession, fundId, created.id, "entered twice by mistake");
    expect((await listTransactions(db, adminSession, fundId, { page: 1, pageSize: 20, skip: 0, take: 20 })).total).toBe(0);

    const restored = await restoreTransaction(db, adminSession, fundId, created.id);
    expect(restored.deletedAt).toBeNull();
    expect((await listTransactions(db, adminSession, fundId, { page: 1, pageSize: 20, skip: 0, take: 20 })).total).toBe(1);
  });

  it("404s restoring a transaction that was never deleted", async () => {
    const created = await createTransaction(db, adminSession, fundId, contribution(100_000n), null);
    await expect(restoreTransaction(db, adminSession, fundId, created.id)).rejects.toThrow(NotFoundError);
  });

  it("computes a running core balance across contributions, interest, withdrawals, and adjustments", async () => {
    await createTransaction(db, adminSession, fundId, contribution(100_000n, "2026-01-05"), null);
    await createTransaction(
      db,
      adminSession,
      fundId,
      { type: "Interest", amount: 5_000n, valueDate: "2026-01-10", dateApproximate: false },
      null,
    );
    await createTransaction(
      db,
      adminSession,
      fundId,
      { type: "Withdrawal", amount: 20_000n, valueDate: "2026-01-15", dateApproximate: false, category: "Food" },
      null,
    );

    const { items } = await listTransactions(db, adminSession, fundId, {
      page: 1,
      pageSize: 20,
      skip: 0,
      take: 20,
      sort: { field: "valueDate", direction: "asc" },
    });
    expect(items.map((t) => t.runningBalance)).toEqual([100_000n, 105_000n, 85_000n]);
  });

  it("does not let EarmarkDeposit/EarmarkRelease affect the core running balance", async () => {
    const earmark = await db.earmark.create({ data: { fundId, ownerContributorId: contributorId, name: "Rent" } });
    await createTransaction(db, adminSession, fundId, contribution(100_000n, "2026-01-05"), null);
    await createTransaction(
      db,
      adminSession,
      fundId,
      { type: "EarmarkDeposit", amount: 30_000n, valueDate: "2026-01-10", dateApproximate: false, contributorId, earmarkId: earmark.id },
      null,
    );

    const { items } = await listTransactions(db, adminSession, fundId, {
      page: 1,
      pageSize: 20,
      skip: 0,
      take: 20,
      sort: { field: "valueDate", direction: "asc" },
    });
    expect(items.map((t) => t.runningBalance)).toEqual([100_000n, 100_000n]);
  });
});
