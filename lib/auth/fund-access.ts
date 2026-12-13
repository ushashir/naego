import type { PrismaClient } from "@prisma/client";
import { ForbiddenError } from "@/lib/http/errors";
import type { AccessTokenPayload } from "./access-token";

/**
 * The database-querying half of session.ts's requireFundMember, split
 * out so it can run in a plain integration test (no next/headers
 * cookies(), which only works inside a real Next.js request) and so
 * lib/funds/* can reuse it while taking their database client as a
 * parameter, the same way lib/db/audit.ts's recordAudit does and for
 * the same reason (see lib/db.ts's `db` export).
 */
export async function assertFundAccess(db: PrismaClient, session: AccessTokenPayload, fundId: string): Promise<void> {
  if (session.role === "Admin") return;
  const membership = await db.fundMember.findUnique({
    where: { fundId_userId: { fundId, userId: session.sub } },
  });
  if (!membership) throw new ForbiddenError();
}
