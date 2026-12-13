import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError, ConflictError, ForbiddenError } from "@/lib/http/errors";
import { recordRawAudit } from "@/lib/db/audit";

/** See lib/funds/funds.ts's top comment for why db/session are explicit parameters here. */

function requireAdmin(session: AccessTokenPayload) {
  if (session.role !== "Admin") throw new ForbiddenError();
}

async function requireFundExists(db: PrismaClient, fundId: string) {
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");
}

export async function listFundMembers(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  requireAdmin(session);
  await requireFundExists(db, fundId);
  return db.fundMember.findMany({
    where: { fundId },
    include: { user: { select: { id: true, email: true, role: true } } },
  });
}

/**
 * Viewer users not already granted access to this fund, for the
 * settings page's "grant access" picker. Not full user management
 * (that's PR 7's admin/users page); just enough to pick someone here.
 */
export async function listGrantableViewers(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  requireAdmin(session);
  await requireFundExists(db, fundId);
  return db.user.findMany({
    where: { role: "Viewer", isActive: true, fundMemberships: { none: { fundId } } },
    select: { id: true, email: true },
    orderBy: { email: "asc" },
  });
}

export async function grantFundMember(db: PrismaClient, session: AccessTokenPayload, fundId: string, userId: string) {
  requireAdmin(session);
  await requireFundExists(db, fundId);

  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError("User not found.");

  try {
    return await db.$transaction(async (tx) => {
      const created = await tx.fundMember.create({ data: { fundId, userId, createdBy: session.sub } });
      await recordRawAudit(tx, {
        action: "FundMember.create",
        entityType: "FundMember",
        entityId: userId,
        fundId,
        after: created,
      });
      return created;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ConflictError("This user already has access to this fund.");
    }
    throw err;
  }
}

export async function revokeFundMember(db: PrismaClient, session: AccessTokenPayload, fundId: string, userId: string) {
  requireAdmin(session);

  const existing = await db.fundMember.findUnique({ where: { fundId_userId: { fundId, userId } } });
  if (!existing) throw new NotFoundError("This user is not a member of this fund.");

  await db.$transaction(async (tx) => {
    await tx.fundMember.delete({ where: { fundId_userId: { fundId, userId } } });
    await recordRawAudit(tx, {
      action: "FundMember.delete",
      entityType: "FundMember",
      entityId: userId,
      fundId,
      before: existing,
    });
  });
}
