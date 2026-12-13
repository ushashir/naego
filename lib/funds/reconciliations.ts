import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import { signedCoreAmount } from "./transactions";
import type { CreateReconciliationInput } from "@/lib/schemas/reconciliation";

export async function listReconciliations(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  await assertFundAccess(db, session, fundId);
  return db.reconciliation.findMany({ where: { fundId }, orderBy: { asOfDate: "desc" } });
}

/**
 * RPT-3: computes the fund's core pot as of the given date fresh from
 * the ledger, never trusting a client-supplied figure, then saves the
 * comparison against the bank's stated balance as a snapshot. Core
 * pot, not account balance (core + earmarks): matches the one
 * reconciliation prisma/seed.ts already seeds for Axa (statement
 * 3,680k vs. computed 3,675k, both core-pot figures, per docs/PRD.md
 * section 10's first open question), and a bank statement for an
 * account with money earmarked for something specific (e.g. rent
 * parked for a later payment) is checked against the fund's own core
 * bookkeeping, not against money that's already spoken for.
 */
export async function createReconciliation(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  input: CreateReconciliationInput,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");

  const asOf = new Date(input.asOfDate);
  const rows = await db.transaction.findMany({
    where: { fundId, valueDate: { lte: asOf } },
    select: { type: true, amount: true, direction: true },
  });
  const computedBalance = rows.reduce((sum, t) => sum + signedCoreAmount(t), 0n);
  const difference = input.statementBalance - computedBalance;

  return db.$transaction(async (tx) => {
    const created = await tx.reconciliation.create({
      data: {
        fundId,
        asOfDate: asOf,
        statementBalance: input.statementBalance,
        computedBalance,
        difference,
        note: input.note,
        createdBy: session.sub,
      },
    });
    await recordAudit(tx, { model: "Reconciliation", kind: "create", entityId: created.id, before: null, after: created });
    return created;
  });
}
