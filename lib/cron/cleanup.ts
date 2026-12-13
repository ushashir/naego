import type { PrismaClient } from "@prisma/client";

/**
 * Vercel Cron on Hobby runs at most once a day, which is why this is
 * one batched job rather than something more frequent (docs/DEPLOYMENT.md
 * section 6). Idempotency keys already carry their own `expiresAt`
 * (24h, lib/http/idempotency.ts); sign-in attempts have no stored
 * expiry, so this prunes anything older than a day - the rate limit
 * itself only ever looks back 60 seconds (lib/auth/rate-limit.ts), so
 * nothing a day old is ever still relevant to a live check.
 */
export async function runCleanup(db: PrismaClient, now: Date = new Date()) {
  const signInAttemptCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [expiredKeys, oldAttempts] = await Promise.all([
    db.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.signInAttempt.deleteMany({ where: { attemptedAt: { lt: signInAttemptCutoff } } }),
  ]);

  return { expiredIdempotencyKeys: expiredKeys.count, oldSignInAttempts: oldAttempts.count };
}
