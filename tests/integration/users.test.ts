import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { createExtendedTestClient, truncateAll } from "./helpers";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { ForbiddenError, ConflictError } from "@/lib/http/errors";
import { listUsers, createUser, updateUser } from "@/lib/users/users";

function session(userId: string, role: "Admin" | "Viewer"): AccessTokenPayload {
  return { sub: userId, role, mustChangePassword: false };
}

describe("users", () => {
  let db: PrismaClient;
  let admin: { id: string };
  let adminSession: AccessTokenPayload;

  beforeAll(() => {
    db = createExtendedTestClient();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
    admin = await db.user.create({ data: { email: "admin@example.com", passwordHash: await hash("x"), role: "Admin" } });
    adminSession = session(admin.id, "Admin");
  });

  it("creates a user with a temporary password and mustChangePassword set", async () => {
    const created = await createUser(db, adminSession, { email: "new@example.com", temporaryPassword: "temp1234", role: "Viewer" });
    expect(created.mustChangePassword).toBe(true);
    expect(created).not.toHaveProperty("passwordHash");

    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: created.id } });
    expect(row.action).toBe("User.create");
    expect(JSON.stringify(row.afterJson)).not.toContain("passwordHash");
  });

  it("rejects a duplicate email", async () => {
    await createUser(db, adminSession, { email: "dup@example.com", temporaryPassword: "temp1234", role: "Viewer" });
    await expect(
      createUser(db, adminSession, { email: "dup@example.com", temporaryPassword: "temp1234", role: "Viewer" }),
    ).rejects.toThrow(ConflictError);
  });

  it("rejects user creation by a non-admin", async () => {
    const viewer = await db.user.create({ data: { email: "viewer@example.com", passwordHash: await hash("x"), role: "Viewer" } });
    await expect(
      createUser(db, session(viewer.id, "Viewer"), { email: "x@example.com", temporaryPassword: "temp1234", role: "Viewer" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("blocks demoting the only active admin", async () => {
    await expect(updateUser(db, adminSession, admin.id, { role: "Viewer" })).rejects.toThrow(ConflictError);
  });

  it("blocks deactivating the only active admin", async () => {
    await expect(updateUser(db, adminSession, admin.id, { isActive: false })).rejects.toThrow(ConflictError);
  });

  it("allows demoting an admin when another active admin remains", async () => {
    const other = await db.user.create({ data: { email: "other-admin@example.com", passwordHash: await hash("x"), role: "Admin" } });
    const updated = await updateUser(db, adminSession, other.id, { role: "Viewer" });
    expect(updated.role).toBe("Viewer");
  });

  it("promotes a viewer to admin and lists all users", async () => {
    const viewer = await createUser(db, adminSession, { email: "to-promote@example.com", temporaryPassword: "temp1234", role: "Viewer" });
    const promoted = await updateUser(db, adminSession, viewer.id, { role: "Admin" });
    expect(promoted.role).toBe("Admin");

    const all = await listUsers(db, adminSession);
    expect(all.items).toHaveLength(2);
    expect(all.total).toBe(2);
  });
});
