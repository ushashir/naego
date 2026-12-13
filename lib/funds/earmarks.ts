import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError, ForbiddenError, ConflictError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import type { CreateEarmarkInput, UpdateEarmarkInput } from "@/lib/schemas/earmark";

async function requireFundExists(db: PrismaClient, fundId: string) {
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");
}

export async function listEarmarks(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  await assertFundAccess(db, session, fundId);
  const earmarks = await db.earmark.findMany({ where: { fundId }, orderBy: { name: "asc" } });
  const balances = await Promise.all(earmarks.map((e) => earmarkBalance(db, e.id)));
  return earmarks.map((e, i) => ({ ...e, balance: balances[i]! }));
}

async function earmarkBalance(db: PrismaClient, earmarkId: string): Promise<bigint> {
  const [deposits, releases] = await Promise.all([
    db.transaction.aggregate({ where: { earmarkId, type: "EarmarkDeposit" }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { earmarkId, type: "EarmarkRelease" }, _sum: { amount: true } }),
  ]);
  return (deposits._sum.amount ?? 0n) - (releases._sum.amount ?? 0n);
}

export async function createEarmark(db: PrismaClient, session: AccessTokenPayload, fundId: string, input: CreateEarmarkInput) {
  if (session.role !== "Admin") throw new ForbiddenError();
  await requireFundExists(db, fundId);

  return db.$transaction(async (tx) => {
    const created = await tx.earmark.create({
      data: {
        fundId,
        ownerContributorId: input.ownerContributorId,
        name: input.name,
        targetAmount: input.targetAmount,
        dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
        createdBy: session.sub,
      },
    });
    await recordAudit(tx, { model: "Earmark", kind: "create", entityId: created.id, before: null, after: created });
    return created;
  });
}

export async function updateEarmark(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  earmarkId: string,
  input: UpdateEarmarkInput,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.earmark.findFirst({ where: { id: earmarkId, fundId } });
  if (!existing) throw new NotFoundError("Earmark not found.");

  return db.$transaction(async (tx) => {
    const updated = await tx.earmark.update({
      where: { id: earmarkId },
      data: {
        ownerContributorId: input.ownerContributorId,
        name: input.name,
        targetAmount: input.targetAmount,
        dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
        updatedBy: session.sub,
      },
    });
    await recordAudit(tx, { model: "Earmark", kind: "update", entityId: earmarkId, before: existing, after: updated });
    return updated;
  });
}

/** EAR-3: closing requires a zero balance (deposits - releases), computed fresh, not trusted from the client. */
export async function closeEarmark(db: PrismaClient, session: AccessTokenPayload, fundId: string, earmarkId: string) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.earmark.findFirst({ where: { id: earmarkId, fundId } });
  if (!existing) throw new NotFoundError("Earmark not found.");

  const balance = await earmarkBalance(db, earmarkId);
  if (balance !== 0n) {
    throw new ConflictError(`This earmark still has a balance of ${balance.toString()} kobo; it must be zero before closing.`);
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.earmark.update({ where: { id: earmarkId }, data: { status: "Closed", updatedBy: session.sub } });
    await recordAudit(tx, { model: "Earmark", kind: "update", entityId: earmarkId, before: existing, after: updated });
    return updated;
  });
}
