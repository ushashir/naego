import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { softDeleteExtension } from "@/lib/db/soft-delete-extension";
import { createTestClient, truncateAll } from "./helpers";

describe("soft-delete extension (docs/DATA-MODEL.md section 5)", () => {
  let prisma: ReturnType<typeof applyExtension>;
  let fundId: string;

  function applyExtension(client: PrismaClient) {
    return client.$extends(softDeleteExtension);
  }

  beforeAll(async () => {
    prisma = applyExtension(createTestClient());
    const fund = await prisma.fund.create({
      data: { name: "Soft Delete Test Fund", style: "PooledSavings", startDate: new Date("2026-01-01") },
    });
    fundId = fund.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await truncateAll();
  });

  it("hides a soft-deleted row from a default findUnique", async () => {
    const txn = await prisma.transaction.create({
      data: { fundId, type: "OpeningBalance", amount: 500n, valueDate: new Date("2026-01-01") },
    });

    await prisma.transaction.update({
      where: { id: txn.id },
      data: { deletedAt: new Date(), deleteReason: "test" },
    });

    const found = await prisma.transaction.findUnique({ where: { id: txn.id } });
    expect(found).toBeNull();
  });

  it("hides a soft-deleted row from a default findMany", async () => {
    const found = await prisma.transaction.findMany({ where: { fundId } });
    expect(found.every((t) => t.deletedAt === null)).toBe(true);
  });

  it("finds a soft-deleted row when the caller's where names deletedAt explicitly", async () => {
    const txn = await prisma.transaction.create({
      data: { fundId, type: "OpeningBalance", amount: 777n, valueDate: new Date("2026-01-01") },
    });
    await prisma.transaction.update({
      where: { id: txn.id },
      data: { deletedAt: new Date(), deleteReason: "test" },
    });

    const found = await prisma.transaction.findFirst({
      where: { id: txn.id, deletedAt: { not: null } },
    });
    expect(found?.id).toBe(txn.id);
  });

  it("restore (clearing deletedAt) makes the row visible to default reads again", async () => {
    const txn = await prisma.transaction.create({
      data: { fundId, type: "OpeningBalance", amount: 321n, valueDate: new Date("2026-01-01") },
    });
    await prisma.transaction.update({
      where: { id: txn.id },
      data: { deletedAt: new Date(), deleteReason: "test" },
    });

    await prisma.transaction.update({
      where: { id: txn.id, deletedAt: { not: null } },
      data: { deletedAt: null, deletedBy: null, deleteReason: null },
    });

    const found = await prisma.transaction.findUnique({ where: { id: txn.id } });
    expect(found?.id).toBe(txn.id);
  });

  it("does not filter models outside the soft-delete list", async () => {
    // Earmark is soft-deletable but Fund rows created above have no
    // deletedAt set; a plain findUnique by id should still find it,
    // proving the extension isn't accidentally excluding everything.
    const found = await prisma.fund.findUnique({ where: { id: fundId } });
    expect(found?.id).toBe(fundId);
  });
});
