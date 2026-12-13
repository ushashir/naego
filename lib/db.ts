import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { softDeleteExtension } from "@/lib/db/soft-delete-extension";

function createClient() {
  const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter }).$extends(softDeleteExtension);
}

type NaegoPrismaClient = ReturnType<typeof createClient>;

declare global {
  var __prisma: NaegoPrismaClient | undefined;
}

// Reused across hot reloads in dev and across invocations of the same
// Vercel Function instance; a fresh client per request would exhaust
// Neon's pooled connections under load.
export const prisma = globalThis.__prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}

/**
 * The same client, viewed as the plain (unextended) PrismaClient type.
 * TypeScript cannot unify an extended client's generic method
 * signatures with a hand-written parameter type across different
 * extension instantiations (the same issue worked around locally in
 * lib/db/audit.ts's AuditLogWriter and lib/auth/rate-limit.ts's
 * SignInAttemptStore); casting once here, rather than at every call
 * site, lets lib/funds/* (and anything similar) declare their database
 * parameter as plain `PrismaClient` and accept either this real,
 * Neon-backed, soft-delete-extended client or a test's unextended one
 * (tests/integration/helpers.ts's createTestClient()) without a fight.
 * The object is still the real extended client at runtime; only its
 * static type changes.
 */
export const db: PrismaClient = prisma as unknown as PrismaClient;
