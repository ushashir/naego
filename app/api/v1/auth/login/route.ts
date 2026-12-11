import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { UnauthorizedError, TooManyRequestsError } from "@/lib/http/errors";
import { prisma } from "@/lib/db";
import { recordRawAudit } from "@/lib/db/audit";
import { LoginSchema } from "@/lib/schemas/auth";
import { verifyPassword } from "@/lib/auth/password";
import { signAccessToken, generateRefreshToken } from "@/lib/auth/tokens";
import { setSessionCookies } from "@/lib/auth/session";
import { isRateLimited, recordSignInAttempt } from "@/lib/auth/rate-limit";
import { MAX_FAILED_ATTEMPTS, LOCKOUT_DURATION_MS } from "@/lib/auth/lockout";

const GENERIC_FAILURE_MESSAGE = "Incorrect email or password.";

/**
 * Follows docs/FLOWS.md section 1, with one correction made while
 * building it: the rate limit there is checked only in the "user found"
 * branch, but a per-IP limit has to count every attempt regardless of
 * whether the email exists, or it does nothing to stop someone from
 * brute-forcing many different emails. Every call records one
 * SignInAttempt and is checked against the limit before anything else.
 */
export const POST = withApiHandler(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? "unknown";

  await recordSignInAttempt(prisma, ip);
  if (await isRateLimited(prisma, ip)) {
    throw new TooManyRequestsError();
  }

  const { email, password } = LoginSchema.parse(await req.json());

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !user.isActive) {
    await prisma.$transaction((tx) =>
      recordRawAudit(tx, { action: "SignIn.failure", entityType: "User", entityId: user?.id ?? null }),
    );
    throw new UnauthorizedError(GENERIC_FAILURE_MESSAGE);
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await prisma.$transaction((tx) =>
      recordRawAudit(tx, { action: "SignIn.failure", entityType: "User", entityId: user.id }),
    );
    throw new UnauthorizedError("This account is locked. Try again in a few minutes.");
  }

  const passwordOk = await verifyPassword(password, user.passwordHash);

  if (!passwordOk) {
    const failedAttempts = user.failedAttempts + 1;
    const lockedUntil = failedAttempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedAttempts, lockedUntil } });
      await recordRawAudit(tx, { action: "SignIn.failure", entityType: "User", entityId: user.id });
    });

    throw new UnauthorizedError(GENERIC_FAILURE_MESSAGE);
  }

  const accessToken = await signAccessToken({
    sub: user.id,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  });
  const refresh = generateRefreshToken();

  await prisma.$transaction(async (tx) => {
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
  });

  await setSessionCookies(accessToken, refresh.token);

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
  });
});
