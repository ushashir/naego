import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { prisma } from "@/lib/db";
import { recordRawAudit } from "@/lib/db/audit";
import { getRefreshCookie, clearSessionCookies, getSession } from "@/lib/auth/session";
import { hashRefreshToken } from "@/lib/auth/tokens";

/**
 * Revokes every refresh token the signed-in user currently has, i.e.
 * signs them out everywhere (AUTH-6), not just this one device/session;
 * v1 has no separate "log out of just this device" action.
 */
export const POST = withApiHandler(async () => {
  const session = await getSession();
  const rawToken = await getRefreshCookie();

  const userId = session?.sub ?? (rawToken ? (await lookupUserIdByToken(rawToken)) : null);

  if (userId) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordRawAudit(tx, {
        action: "SignOut",
        entityType: "User",
        entityId: userId,
        actorUserId: userId,
      });
    });
  }

  await clearSessionCookies();
  return NextResponse.json({ ok: true });
});

async function lookupUserIdByToken(rawToken: string): Promise<string | null> {
  const token = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(rawToken) },
  });
  return token?.userId ?? null;
}
