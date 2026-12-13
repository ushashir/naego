import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { ConflictError, ValidationError } from "@/lib/http/errors";
import { createFund } from "@/lib/funds/funds";
import { createContributor } from "@/lib/funds/contributors";
import { createTransaction } from "@/lib/funds/transactions";
import { createObligation, settleObligation, netPositionByContributor } from "@/lib/funds/obligations";
import type { CreateFundInput } from "@/lib/schemas/fund";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}
function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const baseFundInput: CreateFundInput = { name: "Test Fund", currency: "NGN", style: "SharedWallet", startDate: "2026-01-01" };

describe("obligations (OBL-1 through OBL-3)", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;
  let fundId: string;
  let debtorId: string;
  let creditorId: string;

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
    debtorId = (await createContributor(db, adminSession, fundId, { displayName: "Precious", color: "#3b82f6" })).id;
    creditorId = (await createContributor(db, adminSession, fundId, { displayName: "Bunmi", color: "#ef4444" })).id;
  });

  it("creates an obligation", async () => {
    const obligation = await withActor(admin.id, () =>
      createObligation(db, adminSession, fundId, {
        debtorContributorId: debtorId,
        creditorContributorId: creditorId,
        amount: 440_000n,
        reason: "Food refund",
        incurredOn: "2026-01-10",
      }),
    );
    expect(obligation.status).toBe("Open");
  });

  it("rejects an obligation where the debtor and creditor are the same contributor", async () => {
    await expect(
      createObligation(db, adminSession, fundId, {
        debtorContributorId: debtorId,
        creditorContributorId: debtorId,
        amount: 1_000n,
        reason: "x",
        incurredOn: "2026-01-10",
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("partially then fully settles an obligation, updating status each time", async () => {
    const obligation = await withActor(admin.id, () =>
      createObligation(db, adminSession, fundId, {
        debtorContributorId: debtorId,
        creditorContributorId: creditorId,
        amount: 100_000n,
        reason: "Food refund",
        incurredOn: "2026-01-10",
      }),
    );
    const payment1 = await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 40_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId: debtorId },
        null,
      ),
    );

    const afterFirst = await withActor(admin.id, () =>
      settleObligation(db, adminSession, fundId, obligation.id, { transactionId: payment1.id, amount: 40_000n }),
    );
    expect(afterFirst.obligation.status).toBe("PartiallySettled");

    const payment2 = await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 60_000n, valueDate: "2026-01-20", dateApproximate: false, contributorId: debtorId },
        null,
      ),
    );
    const afterSecond = await withActor(admin.id, () =>
      settleObligation(db, adminSession, fundId, obligation.id, { transactionId: payment2.id, amount: 60_000n }),
    );
    expect(afterSecond.obligation.status).toBe("Settled");
  });

  it("rejects settling past the obligation's own amount", async () => {
    const obligation = await withActor(admin.id, () =>
      createObligation(db, adminSession, fundId, {
        debtorContributorId: debtorId,
        creditorContributorId: creditorId,
        amount: 50_000n,
        reason: "x",
        incurredOn: "2026-01-10",
      }),
    );
    const payment = await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 90_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId: debtorId },
        null,
      ),
    );

    await expect(
      settleObligation(db, adminSession, fundId, obligation.id, { transactionId: payment.id, amount: 90_000n }),
    ).rejects.toThrow(ConflictError);
  });

  it("computes net position per contributor from the remaining (unsettled) balance", async () => {
    const obligation = await withActor(admin.id, () =>
      createObligation(db, adminSession, fundId, {
        debtorContributorId: debtorId,
        creditorContributorId: creditorId,
        amount: 100_000n,
        reason: "x",
        incurredOn: "2026-01-10",
      }),
    );
    const payment = await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 40_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId: debtorId },
        null,
      ),
    );
    await withActor(admin.id, () =>
      settleObligation(db, adminSession, fundId, obligation.id, { transactionId: payment.id, amount: 40_000n }),
    );

    const positions = await netPositionByContributor(db, adminSession, fundId);
    const debtor = positions.find((p) => p.contributorId === debtorId)!;
    const creditor = positions.find((p) => p.contributorId === creditorId)!;
    expect(debtor.owes).toBe("60000");
    expect(creditor.owed).toBe("60000");
  });
});
