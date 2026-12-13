import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError, ConflictError, ForbiddenError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import type { CreateContributorInput, UpdateContributorInput } from "@/lib/schemas/contributor";

/** See lib/funds/funds.ts's top comment for why db/session are explicit parameters here. */

export async function listContributors(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  await assertFundAccess(db, session, fundId);
  return db.contributor.findMany({ where: { fundId }, orderBy: { displayName: "asc" } });
}

async function requireFundExists(db: PrismaClient, fundId: string) {
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");
}

export async function createContributor(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  input: CreateContributorInput,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  await requireFundExists(db, fundId);

  const duplicateMessage = `"${input.displayName}" is already a contributor in this fund.`;

  try {
    return await db.$transaction(async (tx) => {
      const existing = await tx.contributor.findUnique({
        where: { fundId_displayName: { fundId, displayName: input.displayName } },
      });
      if (existing) throw new ConflictError(duplicateMessage);

      const created = await tx.contributor.create({
        data: {
          fundId,
          displayName: input.displayName,
          userId: input.userId,
          color: input.color,
          monthlyTarget: input.monthlyTarget,
          createdBy: session.sub,
        },
      });
      await recordAudit(tx, { model: "Contributor", kind: "create", entityId: created.id, before: null, after: created });
      return created;
    });
  } catch (err) {
    // The pre-check above closes the common case; this catches the rare
    // race of two concurrent creates with the same name, which the
    // database's own unique constraint still rejects.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ConflictError(duplicateMessage);
    }
    throw err;
  }
}

export async function updateContributor(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  contributorId: string,
  input: UpdateContributorInput,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.contributor.findFirst({ where: { id: contributorId, fundId } });
  if (!existing) throw new NotFoundError("Contributor not found.");

  return db.$transaction(async (tx) => {
    const updated = await tx.contributor.update({
      where: { id: contributorId },
      data: {
        displayName: input.displayName,
        userId: input.userId,
        color: input.color,
        monthlyTarget: input.monthlyTarget,
        isActive: input.isActive,
        updatedBy: session.sub,
      },
    });
    await recordAudit(tx, { model: "Contributor", kind: "update", entityId: contributorId, before: existing, after: updated });
    return updated;
  });
}

export async function deleteContributor(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  contributorId: string,
  reason: string,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.contributor.findFirst({ where: { id: contributorId, fundId } });
  if (!existing) throw new NotFoundError("Contributor not found.");

  return db.$transaction(async (tx) => {
    const deleted = await tx.contributor.update({
      where: { id: contributorId },
      data: { deletedAt: new Date(), deletedBy: session.sub, deleteReason: reason },
    });
    await recordAudit(tx, { model: "Contributor", kind: "delete", entityId: contributorId, before: existing, after: deleted });
    return deleted;
  });
}
