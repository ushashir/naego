import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { ConflictError, ForbiddenError } from "@/lib/http/errors";
import { createFund } from "@/lib/funds/funds";
import { createContributor } from "@/lib/funds/contributors";
import { createTransaction } from "@/lib/funds/transactions";
import { createEarmark, closeEarmark, listEarmarks } from "@/lib/funds/earmarks";
import type { CreateFundInput } from "@/lib/schemas/fund";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}
function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const baseFundInput: CreateFundInput = { name: "Test Fund", currency: "NGN", style: "PooledSavings", startDate: "2026-01-01" };

describe("earmarks (EAR-1 through EAR-3)", () => {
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
    const contributor = await createContributor(db, adminSession, fundId, { displayName: "Usha", color: "#3b82f6" });
    contributorId = contributor.id;
  });

  it("creates an earmark and lists it", async () => {
    const earmark = await withActor(admin.id, () =>
      createEarmark(db, adminSession, fundId, { ownerContributorId: contributorId, name: "Rent" }),
    );
    expect(earmark.status).toBe("Open");

    const list = await listEarmarks(db, adminSession, fundId);
    expect(list).toHaveLength(1);
  });

  it("rejects earmark creation by a non-admin", async () => {
    await expect(
      createEarmark(db, session(admin.id, "Viewer"), fundId, { ownerContributorId: contributorId, name: "Rent" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("blocks closing an earmark with a non-zero balance", async () => {
    const earmark = await withActor(admin.id, () =>
      createEarmark(db, adminSession, fundId, { ownerContributorId: contributorId, name: "Rent" }),
    );
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "EarmarkDeposit", amount: 500_000n, valueDate: "2026-01-20", dateApproximate: false, contributorId, earmarkId: earmark.id },
        null,
      ),
    );

    await expect(closeEarmark(db, adminSession, fundId, earmark.id)).rejects.toThrow(ConflictError);
  });

  it("allows closing an earmark once deposits and releases net to zero", async () => {
    const earmark = await withActor(admin.id, () =>
      createEarmark(db, adminSession, fundId, { ownerContributorId: contributorId, name: "Rent" }),
    );
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "EarmarkDeposit", amount: 500_000n, valueDate: "2026-01-20", dateApproximate: false, contributorId, earmarkId: earmark.id },
        null,
      ),
    );
    await withActor(admin.id, () =>
      createTransaction(
        db,
        adminSession,
        fundId,
        { type: "EarmarkRelease", amount: 500_000n, valueDate: "2026-01-25", dateApproximate: false, earmarkId: earmark.id },
        null,
      ),
    );

    const closed = await closeEarmark(db, adminSession, fundId, earmark.id);
    expect(closed.status).toBe("Closed");
  });
});
