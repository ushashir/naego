import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { createExtendedTestClient, truncateAll } from "./helpers";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { listAuditLogs } from "@/lib/audit/query";
import { runWithAuditContext } from "@/lib/db/audit-context";
import { createFund } from "@/lib/funds/funds";
import type { CreateFundInput } from "@/lib/schemas/fund";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}

function withActor<T>(actorUserId: string, fn: () => Promise<T>): Promise<T> {
  return runWithAuditContext({ actorUserId, requestId: "test", ip: null, userAgent: null }, fn);
}

const pagination = { page: 1, pageSize: 20, skip: 0, take: 20 };

describe("audit logs (LOG-4)", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let viewer: { id: string };

  beforeAll(() => {
    db = createExtendedTestClient();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: await hash("x"), role: "Admin" } });
    viewer = await db.user.create({ data: { email: "viewer@example.com", passwordHash: await hash("x"), role: "Viewer" } });
  });

  const fundInput: CreateFundInput = { name: "Fund", currency: "NGN", style: "PooledSavings", startDate: "2026-01-01" };

  it("lets an admin see every actor's rows", async () => {
    await withActor(admin.id, () => createFund(db, session(admin.id, "Admin"), fundInput));
    await withActor(viewer.id, () => createFund(db, session(admin.id, "Admin"), { ...fundInput, name: "Fund 2" }));

    const { items, total } = await listAuditLogs(db, session(admin.id, "Admin"), {}, pagination);
    expect(total).toBe(2);
    expect(items.map((i) => i.actorUserId).sort()).toEqual([admin.id, viewer.id].sort());
  });

  it("only ever shows a viewer their own actions, even if they ask for someone else's", async () => {
    await withActor(admin.id, () => createFund(db, session(admin.id, "Admin"), fundInput));
    await withActor(viewer.id, () => createFund(db, session(admin.id, "Admin"), { ...fundInput, name: "Fund 2" }));

    const { items, total } = await listAuditLogs(db, session(viewer.id, "Viewer"), { actorUserId: admin.id }, pagination);
    expect(total).toBe(1);
    expect(items[0]?.actorUserId).toBe(viewer.id);
  });
});
