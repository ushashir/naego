import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { UnauthorizedError } from "@/lib/http/errors";
import { prisma } from "@/lib/db";
import { recordRawAudit } from "@/lib/db/audit";
import { signAccessToken, generateRefreshToken, hashRefreshToken } from "@/lib/auth/tokens";
import { getRefreshCookie, setSessionCookies, clearSessionCookies } from "@/lib/auth/session";

/**
 * Rotation + reuse detection, per docs/FLOWS.md section 2. A refresh
 * token that is already revoked when it's presented means it was
 * already rotated away: someone is replaying an old token, so the
 * whole chain (every refresh token this user currently has unrevoked)
 * is revoked, not just this one.
 */
export const POST = withApiHandler(async () => {
  const rawToken = await getRefreshCookie();
  if (!rawToken) {
    await clearSessionCookies();
    throw new UnauthorizedError();
  }

  const tokenHash = hashRefreshToken(rawToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });

  if (!existing) {
    await clearSessionCookies();
    throw new UnauthorizedError();
  }

  if (existing.revokedAt) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordRawAudit(tx, {
        action: "RefreshToken.reuseDetected",
        entityType: "RefreshToken",
        entityId: existing.id,
        actorUserId: existing.userId,
      });
    });
    await clearSessionCookies();
    throw new UnauthorizedError();
  }

  if (existing.expiresAt < new Date()) {
    await clearSessionCookies();
    throw new UnauthorizedError();
  }

  const user = await prisma.user.findUnique({ where: { id: existing.userId } });
  if (!user || !user.isActive) {
    await clearSessionCookies();
    throw new UnauthorizedError();
  }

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

  const accessToken = await signAccessToken({
    sub: user.id,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  });
  await setSessionCookies(accessToken, next.token);

  return NextResponse.json({ ok: true });
});
