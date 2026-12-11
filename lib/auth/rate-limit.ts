/** Per docs/PRD.md section 9: sign-in rate-limited to 10/min per IP. */
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS_PER_WINDOW = 10;

/**
 * A plain PrismaClient's `signInAttempt` methods and an extended one's
 * (e.g. with the soft-delete extension applied, as lib/db.ts's export
 * is) are both structurally generic over Prisma's internal ExtArgs,
 * which TypeScript will not match against a shared `Pick<PrismaClient,
 * "signInAttempt">` across different extension instantiations (same
 * issue as lib/db/audit.ts's AuditLogWriter). This narrower,
 * hand-written shape is what both actually satisfy.
 */
type SignInAttemptStore = {
  signInAttempt: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see comment above
    count: (args: any) => Promise<any>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see comment above
    create: (args: { data: { ip: string } }) => Promise<any>;
  };
};

/**
 * Takes the client as a parameter, like lib/db/audit.ts's recordAudit,
 * rather than importing the lib/db.ts singleton directly, so a test can
 * pass a plain client against a real Postgres instead of the Neon
 * adapter's client (which can't reach a non-Neon database; confirmed by
 * hand while building this).
 */
export async function isRateLimited(db: SignInAttemptStore, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS);
  const count: number = await db.signInAttempt.count({ where: { ip, attemptedAt: { gte: since } } });
  return count >= MAX_ATTEMPTS_PER_WINDOW;
}

export async function recordSignInAttempt(db: SignInAttemptStore, ip: string): Promise<void> {
  await db.signInAttempt.create({ data: { ip } });
}
