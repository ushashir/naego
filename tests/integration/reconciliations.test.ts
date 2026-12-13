import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { createFund } from "@/lib/funds/funds";
import { createContributor } from "@/lib/funds/contributors";
import { createTransaction } from "@/lib/funds/transactions";
import { createReconciliation } from "@/lib/funds/reconciliations";
import type { CreateFundInput } from "@/lib/schemas/fund";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}
function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const baseFundInput: CreateFundInput = { name: "Test Fund", currency: "NGN", style: "PooledSavings", startDate: "2026-01-01" };

describe("reconciliations (RPT-3)", () => {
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

  it("computes the core balance fresh and saves the difference against the stated balance", async () => {
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 100_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId },
        null,
      ),
    );

    const reconciliation = await withActor(admin.id, () =>
      createReconciliation(db, adminSession, fundId, { asOfDate: "2026-01-31", statementBalance: 105_000n }),
    );
    expect(reconciliation.computedBalance).toBe(100_000n);
    expect(reconciliation.difference).toBe(5_000n);
  });

  it("only counts transactions up to the given date", async () => {
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 100_000n, valueDate: "2026-01-15", dateApproximate: false, contributorId },
        null,
      ),
    );
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "Contribution", amount: 50_000n, valueDate: "2026-02-15", dateApproximate: false, contributorId },
        null,
      ),
    );

    const reconciliation = await withActor(admin.id, () =>
      createReconciliation(db, adminSession, fundId, { asOfDate: "2026-01-31", statementBalance: 100_000n }),
    );
    expect(reconciliation.computedBalance).toBe(100_000n);
  });
});
