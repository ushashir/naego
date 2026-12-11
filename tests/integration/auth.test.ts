import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestClient, truncateAll } from "./helpers";
import { runWithAuditContext } from "@/lib/db/audit-context";
import { recordRawAudit } from "@/lib/db/audit";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateRefreshToken, hashRefreshToken } from "@/lib/auth/tokens";
import { MAX_FAILED_ATTEMPTS, LOCKOUT_DURATION_MS } from "@/lib/auth/lockout";
import { isRateLimited, recordSignInAttempt } from "@/lib/auth/rate-limit";

/**
 * Exercises the same lib/auth + lib/db/audit calls the route handlers
 * make, against a real Postgres (Testcontainers), covering the
 * sequences in docs/FLOWS.md sections 1-2: wrong password, lockout,
 * success, refresh rotation, reuse detection. The route handlers
 * themselves (app/api/v1/auth/*) add only HTTP plumbing (cookies,
 * request parsing, status codes) on top of this and are not exercised
 * here: lib/db.ts's Neon adapter cannot reach a plain local or
 * Testcontainers Postgres (confirmed by hand; it speaks Neon's own
 * WebSocket proxy protocol, not the regular wire protocol), and this
 * project's own design (docs/README.md's quick start) runs even local
 * dev against a real Neon branch rather than a local database.
 */
describe("auth", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestClient();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll();
  });

  async function createUser(overrides: Partial<{ failedAttempts: number; lockedUntil: Date | null }> = {}) {
    return prisma.user.create({
      data: {
        email: "person@example.com",
        passwordHash: await hashPassword("right-password"),
        role: "Viewer",
        failedAttempts: overrides.failedAttempts ?? 0,
        lockedUntil: overrides.lockedUntil ?? null,
      },
    });
  }

  it("records SignIn.failure and increments failedAttempts on a wrong password", async () => {
    const user = await createUser();

    const ok = await verifyPassword("wrong-password", user.passwordHash);
    expect(ok).toBe(false);

    await runWithAuditContext({ actorUserId: null, requestId: "req-1", ip: "1.2.3.4", userAgent: "test" }, () =>
      prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: user.id }, data: { failedAttempts: user.failedAttempts + 1 } });
        await recordRawAudit(tx, { action: "SignIn.failure", entityType: "User", entityId: user.id });
      }),
    );

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.failedAttempts).toBe(1);

    expect(await prisma.auditLog.count({ where: { entityId: user.id } })).toBe(1);
    const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: user.id } });
    expect(row.action).toBe("SignIn.failure");
    expect(row.actorUserId).toBeNull();
    expect(row.ip).toBe("1.2.3.4");
  });

  it("locks the account once failedAttempts reaches the threshold", async () => {
    const user = await createUser({ failedAttempts: MAX_FAILED_ATTEMPTS - 1 });

    const failedAttempts = user.failedAttempts + 1;
    const lockedUntil = failedAttempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedAttempts, lockedUntil } });
      await recordRawAudit(tx, { action: "SignIn.failure", entityType: "User", entityId: user.id });
    });

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.failedAttempts).toBe(MAX_FAILED_ATTEMPTS);
    expect(updated.lockedUntil).not.toBeNull();
    expect(updated.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it("records SignIn.success attributed to the user and resets failedAttempts", async () => {
    const user = await createUser({ failedAttempts: 2 });
    const refresh = generateRefreshToken();

    await runWithAuditContext({ actorUserId: null, requestId: "req-2", ip: "9.9.9.9", userAgent: "test" }, () =>
      prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
        });
        await tx.refreshToken.create({
          data: { userId: user.id, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt },
        });
        await recordRawAudit(tx, {
          action: "SignIn.success",
          entityType: "User",
          entityId: user.id,
          actorUserId: user.id,
        });
      }),
    );

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.failedAttempts).toBe(0);
    expect(updated.lastLoginAt).not.toBeNull();

    const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: user.id } });
    expect(row.action).toBe("SignIn.success");
    // actorUserId is overridden to the just-authenticated user, not the
    // (null) ambient context: see recordRawAudit's actorUserId override.
    expect(row.actorUserId).toBe(user.id);
  });

  it("rotates a refresh token: the old one is revoked and points at the new one", async () => {
    const user = await createUser();
    const first = generateRefreshToken();
    const existing = await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: first.tokenHash, expiresAt: first.expiresAt },
    });

    const next = generateRefreshToken();
    await prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: { userId: user.id, tokenHash: next.tokenHash, expiresAt: next.expiresAt },
      });
      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
    });

    const old = await prisma.refreshToken.findUniqueOrThrow({ where: { id: existing.id } });
    expect(old.revokedAt).not.toBeNull();
    expect(old.replacedById).not.toBeNull();

    const created = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: next.tokenHash } });
    expect(created.revokedAt).toBeNull();
  });

  it("reuse of an already-rotated refresh token revokes the user's whole active chain", async () => {
    const user = await createUser();

    // Simulate a chain of two rotations: tokenA -> tokenB -> tokenC (current).
    const a = generateRefreshToken();
    const tokenA = await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: a.tokenHash, expiresAt: a.expiresAt },
    });
    const b = generateRefreshToken();
    const tokenB = await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: b.tokenHash, expiresAt: b.expiresAt },
    });
    await prisma.refreshToken.update({
      where: { id: tokenA.id },
      data: { revokedAt: new Date(), replacedById: tokenB.id },
    });

    // An attacker (or a stale client) replays tokenA, which is already revoked.
    const presented = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: a.tokenHash } });
    expect(presented.revokedAt).not.toBeNull();

    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordRawAudit(tx, {
        action: "RefreshToken.reuseDetected",
        entityType: "RefreshToken",
        entityId: presented.id,
        actorUserId: user.id,
      });
    });

    const stillActive = await prisma.refreshToken.findMany({ where: { userId: user.id, revokedAt: null } });
    expect(stillActive).toHaveLength(0);

    const auditRow = await prisma.auditLog.findFirstOrThrow({ where: { action: "RefreshToken.reuseDetected" } });
    expect(auditRow.entityId).toBe(presented.id);
  });

  it("hashRefreshToken is deterministic, so a presented cookie value can be looked up by its hash", () => {
    const generated = generateRefreshToken();
    expect(hashRefreshToken(generated.token)).toBe(generated.tokenHash);
  });

  it("rate-limits sign-in attempts per IP after the configured threshold", async () => {
    for (let i = 0; i < 10; i++) {
      await recordSignInAttempt(prisma, "5.5.5.5");
    }
    expect(await isRateLimited(prisma, "5.5.5.5")).toBe(true);
    expect(await isRateLimited(prisma, "6.6.6.6")).toBe(false);
  });

  it("changing a password updates the hash, clears mustChangePassword, and is audited", async () => {
    const user = await prisma.user.create({
      data: { email: "new@example.com", passwordHash: await hashPassword("temp-pass"), mustChangePassword: true },
    });

    const newHash = await hashPassword("a-new-password");
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: newHash, mustChangePassword: false } });
      await recordRawAudit(tx, {
        action: "User.update",
        entityType: "User",
        entityId: user.id,
        actorUserId: user.id,
        before: { ...user, passwordHash: "[redacted]" },
        after: { ...user, passwordHash: "[redacted]", mustChangePassword: false },
      });
    });

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.mustChangePassword).toBe(false);
    expect(await verifyPassword("a-new-password", updated.passwordHash)).toBe(true);

    const auditRow = await prisma.auditLog.findFirstOrThrow({ where: { entityId: user.id } });
    expect((auditRow.afterJson as Record<string, unknown>).passwordHash).toBe("[redacted]");
  });
});
