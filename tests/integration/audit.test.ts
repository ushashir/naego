import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { softDeleteExtension } from "@/lib/db/soft-delete-extension";
import { recordAudit } from "@/lib/db/audit";
import { runWithAuditContext } from "@/lib/db/audit-context";
import { createTestClient, truncateAll } from "./helpers";

function applyExtension(client: PrismaClient) {
  return client.$extends(softDeleteExtension);
}

describe("recordAudit (docs/adr/0006)", () => {
  let prisma: ReturnType<typeof applyExtension>;
  let fundId: string;

  beforeAll(async () => {
    prisma = applyExtension(createTestClient());
    const fund = await prisma.fund.create({
      data: { name: "Audit Test Fund", style: "PooledSavings", startDate: new Date("2026-01-01") },
    });
    fundId = fund.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await truncateAll();
  });

  it("writes an AuditLog row for a create, in the same transaction", async () => {
    const txnId = await runWithAuditContext(
      { actorUserId: null, requestId: "req-create", ip: "127.0.0.1", userAgent: "vitest" },
      () =>
        prisma.$transaction(async (tx) => {
          const txn = await tx.transaction.create({
            data: { fundId, type: "OpeningBalance", amount: 100n, valueDate: new Date("2026-01-01") },
          });
          await recordAudit(tx, { model: "Transaction", kind: "create", entityId: txn.id, before: null, after: txn });
          return txn.id;
        }),
    );

    const row = await prisma.auditLog.findFirst({ where: { entityId: txnId } });
    expect(row?.action).toBe("Transaction.create");
    expect(row?.requestId).toBe("req-create");
    expect(row?.beforeJson).toBeNull();
    expect(row?.afterJson).not.toBeNull();
  });

  it("classifies a soft-delete update as Transaction.delete, and a restore as Transaction.restore", async () => {
    const txn = await prisma.transaction.create({
      data: { fundId, type: "OpeningBalance", amount: 200n, valueDate: new Date("2026-01-01") },
    });

    await prisma.$transaction(async (tx) => {
      const updated = await tx.transaction.update({
        where: { id: txn.id },
        data: { deletedAt: new Date(), deleteReason: "test" },
      });
      await recordAudit(tx, {
        model: "Transaction",
        kind: "update",
        entityId: txn.id,
        before: txn,
        after: updated,
      });
    });

    const deleteRow = await prisma.auditLog.findFirst({
      where: { entityId: txn.id, action: "Transaction.delete" },
    });
    expect(deleteRow).not.toBeNull();

    await prisma.$transaction(async (tx) => {
      const deleted = await tx.transaction.findFirst({ where: { id: txn.id, deletedAt: { not: null } } });
      const restored = await tx.transaction.update({
        where: { id: txn.id, deletedAt: { not: null } },
        data: { deletedAt: null, deletedBy: null, deleteReason: null },
      });
      await recordAudit(tx, {
        model: "Transaction",
        kind: "update",
        entityId: txn.id,
        before: deleted,
        after: restored,
      });
    });

    const restoreRow = await prisma.auditLog.findFirst({
      where: { entityId: txn.id, action: "Transaction.restore" },
    });
    expect(restoreRow).not.toBeNull();
  });

  it("rolls back the audit row together with the write when the transaction aborts", async () => {
    let txnId = "";
    await expect(
      prisma.$transaction(async (tx) => {
        const txn = await tx.transaction.create({
          data: { fundId, type: "OpeningBalance", amount: 999n, valueDate: new Date("2026-01-01") },
        });
        txnId = txn.id;
        await recordAudit(tx, { model: "Transaction", kind: "create", entityId: txn.id, before: null, after: txn });
        throw new Error("abort on purpose");
      }),
    ).rejects.toThrow("abort on purpose");

    const txn = await prisma.transaction.findUnique({ where: { id: txnId } });
    const auditRow = await prisma.auditLog.findFirst({ where: { entityId: txnId } });
    expect(txn).toBeNull();
    expect(auditRow).toBeNull();
  });
});
