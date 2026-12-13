import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createExtendedTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { ForbiddenError, ConflictError, NotFoundError } from "@/lib/http/errors";
import { listVisibleFunds, getFund, createFund, updateFund, archiveFund } from "@/lib/funds/funds";
import { createContributor, updateContributor, deleteContributor, listContributors } from "@/lib/funds/contributors";
import { grantFundMember, revokeFundMember, listFundMembers, listGrantableViewers } from "@/lib/funds/members";
import type { CreateFundInput } from "@/lib/schemas/fund";

/**
 * Exercises lib/funds/* directly against a real Postgres (Testcontainers),
 * the same way tests/integration/auth.test.ts exercises lib/auth/*: the
 * Neon adapter lib/db.ts normally uses can't reach this database, and
 * these functions don't call next/headers' cookies() themselves (that's
 * the whole point of taking db/session as explicit parameters), so they
 * can be called directly with a plain client and a constructed session.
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

describe("funds", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let viewer: { id: string };
  let adminSession: AccessTokenPayload;
  let viewerSession: AccessTokenPayload;

  beforeAll(() => {
    db = createExtendedTestClient();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: "x", role: "Admin" } });
    viewer = await db.user.create({ data: { email: "viewer@example.com", passwordHash: "x", role: "Viewer" } });
    adminSession = session(admin.id, "Admin");
    viewerSession = session(viewer.id, "Viewer");
  });

  it("creates a fund as admin with default settings merged in", async () => {
    const fund = await withActor(admin.id, () => createFund(db, adminSession, baseFundInput));
    expect(fund.name).toBe("Test Fund");
    expect(fund.version).toBe(1);
    expect(fund.settings).toMatchObject({ allowEarmarks: false, categories: [] });

    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: fund.id } });
    expect(row.action).toBe("Fund.create");
    expect(row.actorUserId).toBe(admin.id);
  });

  it("rejects fund creation by a non-admin", async () => {
    await expect(createFund(db, viewerSession, baseFundInput)).rejects.toThrow(ForbiddenError);
  });

  it("lists only active funds by default, and only a viewer's member funds", async () => {
    const memberFund = await createFund(db, adminSession, baseFundInput);
    const otherFund = await createFund(db, adminSession, { ...baseFundInput, name: "Other Fund" });
    await db.fundMember.create({ data: { fundId: memberFund.id, userId: viewer.id } });

    const adminList = await listVisibleFunds(db, adminSession);
    expect(adminList.total).toBe(2);

    const viewerList = await listVisibleFunds(db, viewerSession);
    expect(viewerList.items.map((f) => f.id)).toEqual([memberFund.id]);
    expect(otherFund).toBeDefined();
  });

  it("a viewer with no membership gets a 403, not a 404, on a fund that exists", async () => {
    const fund = await createFund(db, adminSession, baseFundInput);
    await expect(getFund(db, viewerSession, fund.id)).rejects.toThrow(ForbiddenError);
  });

  it("a viewer who is a member can read the fund", async () => {
    const fund = await createFund(db, adminSession, baseFundInput);
    await db.fundMember.create({ data: { fundId: fund.id, userId: viewer.id } });
    const read = await getFund(db, viewerSession, fund.id);
    expect(read.id).toBe(fund.id);
  });

  it("getFund 404s on an unknown id for an admin", async () => {
    await expect(getFund(db, adminSession, "00000000-0000-7000-8000-000000000000")).rejects.toThrow(NotFoundError);
  });

  it("updates a fund when the version matches, bumping it", async () => {
    const fund = await createFund(db, adminSession, baseFundInput);
    const updated = await updateFund(db, adminSession, fund.id, { ...baseFundInput, name: "Renamed" }, fund.version);
    expect(updated.name).toBe("Renamed");
    expect(updated.version).toBe(2);
  });

  it("returns 409 for a stale version (optimistic concurrency)", async () => {
    const fund = await createFund(db, adminSession, baseFundInput);
    await updateFund(db, adminSession, fund.id, { ...baseFundInput, name: "First edit" }, fund.version);

    await expect(
      updateFund(db, adminSession, fund.id, { ...baseFundInput, name: "Stale edit" }, fund.version),
    ).rejects.toThrow(ConflictError);

    const current = await db.fund.findUniqueOrThrow({ where: { id: fund.id } });
    expect(current.name).toBe("First edit");
  });

  it("archives a fund, which hides it from the default list but not from includeArchived", async () => {
    const fund = await createFund(db, adminSession, baseFundInput);
    const archived = await archiveFund(db, adminSession, fund.id, fund.version);
    expect(archived.status).toBe("Archived");

    expect((await listVisibleFunds(db, adminSession)).items).toHaveLength(0);
    expect((await listVisibleFunds(db, adminSession, { includeArchived: true })).items).toHaveLength(1);
  });
});

describe("contributors", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;
  let fundId: string;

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
  });

  it("creates a contributor and rejects a duplicate display name in the same fund", async () => {
    const created = await createContributor(db, adminSession, fundId, { displayName: "Bunmi", color: "#3b82f6" });
    expect(created.displayName).toBe("Bunmi");

    await expect(
      createContributor(db, adminSession, fundId, { displayName: "Bunmi", color: "#ef4444" }),
    ).rejects.toThrow(ConflictError);
  });

  it("deactivating a contributor keeps it visible; deleting hides it", async () => {
    const created = await createContributor(db, adminSession, fundId, { displayName: "Usha", color: "#10b981" });

    const deactivated = await updateContributor(db, adminSession, fundId, created.id, { isActive: false });
    expect(deactivated.isActive).toBe(false);
    expect((await listContributors(db, adminSession, fundId)).map((c) => c.id)).toContain(created.id);

    await deleteContributor(db, adminSession, fundId, created.id, "created by mistake");
    expect((await listContributors(db, adminSession, fundId)).map((c) => c.id)).not.toContain(created.id);
  });

  it("stores monthlyTarget as a real bigint, not a string, once parsed", async () => {
    const created = await createContributor(db, adminSession, fundId, {
      displayName: "Target haver",
      color: "#3b82f6",
      monthlyTarget: 15_000_00n,
    });
    expect(created.monthlyTarget).toBe(15_000_00n);
  });
});

describe("fund members", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let viewer: { id: string };
  let adminSession: AccessTokenPayload;
  let fundId: string;

  beforeAll(() => {
    db = createExtendedTestClient();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: "x", role: "Admin" } });
    viewer = await db.user.create({ data: { email: "viewer@example.com", passwordHash: "x", role: "Viewer" } });
    adminSession = session(admin.id, "Admin");
    const fund = await createFund(db, adminSession, baseFundInput);
    fundId = fund.id;
  });

  it("grants and revokes access, and a viewer can read the fund only while granted", async () => {
    const viewerSession = session(viewer.id, "Viewer");
    await expect(getFund(db, viewerSession, fundId)).rejects.toThrow(ForbiddenError);

    await grantFundMember(db, adminSession, fundId, viewer.id);
    expect(await getFund(db, viewerSession, fundId)).toMatchObject({ id: fundId });

    await revokeFundMember(db, adminSession, fundId, viewer.id);
    await expect(getFund(db, viewerSession, fundId)).rejects.toThrow(ForbiddenError);
  });

  it("rejects granting the same user twice", async () => {
    await grantFundMember(db, adminSession, fundId, viewer.id);
    await expect(grantFundMember(db, adminSession, fundId, viewer.id)).rejects.toThrow(ConflictError);
  });

  it("excludes an already-granted viewer from the grantable list", async () => {
    expect((await listGrantableViewers(db, adminSession, fundId)).map((u) => u.id)).toContain(viewer.id);
    await grantFundMember(db, adminSession, fundId, viewer.id);
    expect((await listGrantableViewers(db, adminSession, fundId)).map((u) => u.id)).not.toContain(viewer.id);
    expect((await listFundMembers(db, adminSession, fundId)).map((m) => m.userId)).toContain(viewer.id);
  });
});
