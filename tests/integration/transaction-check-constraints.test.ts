import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestClient, truncateAll } from "./helpers";

describe("Transaction type-shape CHECK constraints (docs/DATA-MODEL.md section 4)", () => {
  let prisma: PrismaClient;
  let fundId: string;
  let contributorId: string;
  let earmarkId: string;

  beforeAll(async () => {
    prisma = createTestClient();
    const fund = await prisma.fund.create({
      data: { name: "Test Fund", style: "PooledSavings", startDate: new Date("2026-01-01") },
    });
    fundId = fund.id;
    const contributor = await prisma.contributor.create({
      data: { fundId, displayName: "Alex", color: "#000000" },
    });
    contributorId = contributor.id;
    const earmark = await prisma.earmark.create({
      data: { fundId, ownerContributorId: contributorId, name: "Rent" },
    });
    earmarkId = earmark.id;
  });

  afterEach(async () => {
    await prisma.transaction.deleteMany({ where: { fundId } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await truncateAll();
  });

  it("accepts a well-shaped OpeningBalance", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "OpeningBalance", amount: 1000n, valueDate: new Date("2026-01-01") },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects an OpeningBalance with a contributor", async () => {
    await expect(
      prisma.transaction.create({
        data: {
          fundId,
          type: "OpeningBalance",
          amount: 1000n,
          valueDate: new Date("2026-01-01"),
          contributorId,
        },
      }),
    ).rejects.toThrow();
  });

  it("accepts a well-shaped Contribution", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Contribution", amount: 1000n, valueDate: new Date("2026-01-01"), contributorId },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects a Contribution with no contributor", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Contribution", amount: 1000n, valueDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });

  it("accepts a well-shaped Interest", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Interest", amount: 1000n, valueDate: new Date("2026-01-01") },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects Interest with a contributor", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Interest", amount: 1000n, valueDate: new Date("2026-01-01"), contributorId },
      }),
    ).rejects.toThrow();
  });

  it("accepts a well-shaped Withdrawal", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Withdrawal", amount: 1000n, valueDate: new Date("2026-01-01"), category: "Food" },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects a Withdrawal with no category", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Withdrawal", amount: 1000n, valueDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });

  it("rejects a Withdrawal with an earmark", async () => {
    await expect(
      prisma.transaction.create({
        data: {
          fundId,
          type: "Withdrawal",
          amount: 1000n,
          valueDate: new Date("2026-01-01"),
          category: "Food",
          earmarkId,
        },
      }),
    ).rejects.toThrow();
  });

  it("accepts a well-shaped EarmarkDeposit", async () => {
    await expect(
      prisma.transaction.create({
        data: {
          fundId,
          type: "EarmarkDeposit",
          amount: 1000n,
          valueDate: new Date("2026-01-01"),
          contributorId,
          earmarkId,
        },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects an EarmarkDeposit with no earmark", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "EarmarkDeposit", amount: 1000n, valueDate: new Date("2026-01-01"), contributorId },
      }),
    ).rejects.toThrow();
  });

  it("rejects an EarmarkDeposit with no contributor", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "EarmarkDeposit", amount: 1000n, valueDate: new Date("2026-01-01"), earmarkId },
      }),
    ).rejects.toThrow();
  });

  it("accepts a well-shaped EarmarkRelease", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "EarmarkRelease", amount: 1000n, valueDate: new Date("2026-01-01"), earmarkId },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects an EarmarkRelease with no earmark", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "EarmarkRelease", amount: 1000n, valueDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });

  it("accepts a well-shaped Adjustment", async () => {
    await expect(
      prisma.transaction.create({
        data: {
          fundId,
          type: "Adjustment",
          amount: 1000n,
          valueDate: new Date("2026-01-01"),
          direction: "Credit",
        },
      }),
    ).resolves.toBeDefined();
  });

  it("rejects an Adjustment with no direction", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "Adjustment", amount: 1000n, valueDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });

  it("rejects a zero amount", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "OpeningBalance", amount: 0n, valueDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });

  it("rejects a future value date", async () => {
    await expect(
      prisma.transaction.create({
        data: { fundId, type: "OpeningBalance", amount: 1000n, valueDate: new Date("2099-01-01") },
      }),
    ).rejects.toThrow();
  });
});
