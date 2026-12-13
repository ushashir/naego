import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError, ForbiddenError, ConflictError, ValidationError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import type { CreateObligationInput, SettleObligationInput } from "@/lib/schemas/obligation";

async function requireFundExists(db: PrismaClient, fundId: string) {
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");
}

async function settledAmountOf(db: PrismaClient, obligationId: string): Promise<bigint> {
  const agg = await db.obligationSettlement.aggregate({ where: { obligationId }, _sum: { amount: true } });
  return agg._sum.amount ?? 0n;
}

export async function listObligations(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  await assertFundAccess(db, session, fundId);
  const obligations = await db.obligation.findMany({
    where: { fundId },
    orderBy: { incurredOn: "desc" },
    include: { settlements: true },
  });
  return obligations.map((o) => {
    const settled = o.settlements.reduce((s, x) => s + x.amount, 0n);
    return { ...o, settledAmount: settled, remainingAmount: o.amount - settled };
  });
}

/**
 * OBL-3's "net position ... per contributor": for every contributor in
 * the fund, how much they owe minus how much is owed to them, from the
 * remaining (unsettled) balance of every open or partially settled
 * obligation. "Across funds" is the home page's / a signed-in user's
 * own concern (lib/analytics/summary.ts doesn't need it; see
 * docs/PLAN.md's PR 8 entry for why a full cross-fund rollup by
 * contributor identity, rather than by the signed-in user's own linked
 * contributor rows, was judged out of scope for v1).
 */
export async function netPositionByContributor(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  await assertFundAccess(db, session, fundId);
  const [contributors, obligations] = await Promise.all([
    db.contributor.findMany({ where: { fundId }, select: { id: true, displayName: true } }),
    db.obligation.findMany({ where: { fundId, status: { not: "Settled" } }, include: { settlements: true } }),
  ]);

  return contributors.map((c) => {
    let owes = 0n;
    let owed = 0n;
    for (const o of obligations) {
      const remaining = o.amount - o.settlements.reduce((s, x) => s + x.amount, 0n);
      if (o.debtorContributorId === c.id) owes += remaining;
      if (o.creditorContributorId === c.id) owed += remaining;
    }
    return { contributorId: c.id, displayName: c.displayName, owes: owes.toString(), owed: owed.toString(), net: (owed - owes).toString() };
  });
}

export async function createObligation(db: PrismaClient, session: AccessTokenPayload, fundId: string, input: CreateObligationInput) {
  if (session.role !== "Admin") throw new ForbiddenError();
  await requireFundExists(db, fundId);
  if (input.creditorContributorId === input.debtorContributorId) {
    throw new ValidationError("An obligation's debtor and creditor can't be the same contributor.");
  }

  return db.$transaction(async (tx) => {
    const created = await tx.obligation.create({
      data: {
        fundId,
        debtorContributorId: input.debtorContributorId,
        creditorContributorId: input.creditorContributorId,
        amount: input.amount,
        reason: input.reason,
        incurredOn: new Date(input.incurredOn),
        dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
        createdBy: session.sub,
      },
    });
    await recordAudit(tx, { model: "Obligation", kind: "create", entityId: created.id, before: null, after: created });
    return created;
  });
}

/**
 * OBL-2: settle by linking an existing transaction. Rejects settling
 * past the obligation's own amount (over-settlement), and rejects a
 * transaction from a different fund.
 */
export async function settleObligation(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  obligationId: string,
  input: SettleObligationInput,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const obligation = await db.obligation.findFirst({ where: { id: obligationId, fundId } });
  if (!obligation) throw new NotFoundError("Obligation not found.");

  const transaction = await db.transaction.findFirst({ where: { id: input.transactionId, fundId } });
  if (!transaction) throw new ValidationError("That transaction does not belong to this fund.");

  const alreadySettled = await settledAmountOf(db, obligationId);
  const newTotal = alreadySettled + input.amount;
  if (newTotal > obligation.amount) {
    throw new ConflictError(
      `This would settle ${newTotal.toString()} kobo against an obligation of only ${obligation.amount.toString()} kobo.`,
    );
  }

  return db.$transaction(async (tx) => {
    const settlement = await tx.obligationSettlement.create({
      data: { obligationId, transactionId: input.transactionId, amount: input.amount, createdBy: session.sub },
    });
    const updated = await tx.obligation.update({
      where: { id: obligationId },
      data: { status: newTotal === obligation.amount ? "Settled" : "PartiallySettled", updatedBy: session.sub },
    });
    await recordAudit(tx, { model: "Obligation", kind: "update", entityId: obligationId, before: obligation, after: updated });
    return { obligation: updated, settlement };
  });
}
