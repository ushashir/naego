import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError } from "@/lib/http/errors";
import type { FundSettings } from "@/lib/schemas/fund";
import { computeAnalytics } from "./compute";
import type { AnalyticsResponse } from "./types";

export type AnalyticsQuery = { from?: string; to?: string; contributorId?: string };

/**
 * Fetches everything computeAnalytics needs in one RepeatableRead
 * transaction, so every table is read from the same consistent
 * snapshot (docs/DATA-MODEL.md section 8's "one query" guarantee,
 * achieved here with several simple queries pinned to one snapshot
 * instead of one large query built from SQL CTEs - see docs/PLAN.md's
 * PR 6 entry for why).
 */
export async function getAnalytics(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  query: AnalyticsQuery,
): Promise<AnalyticsResponse> {
  await assertFundAccess(db, session, fundId);

  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");

  const from = query.from ? new Date(query.from) : fund.startDate;
  const to = query.to ? new Date(query.to) : new Date();

  const [transactions, contributors, earmarks, obligations, reconciliations] = await db.$transaction(
    [
      db.transaction.findMany({ where: { fundId }, orderBy: [{ valueDate: "asc" }, { id: "asc" }] }),
      db.contributor.findMany({ where: { fundId } }),
      db.earmark.findMany({ where: { fundId } }),
      db.obligation.findMany({ where: { fundId } }),
      db.reconciliation.findMany({ where: { fundId } }),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );

  const contributorsForCompute = query.contributorId ? contributors.filter((c) => c.id === query.contributorId) : contributors;

  const result = computeAnalytics({
    transactions,
    contributors: contributorsForCompute,
    earmarks,
    obligations,
    reconciliations,
    settings: fund.settings as FundSettings,
    from,
    to,
  });

  if (query.contributorId) {
    result.paymentSizes = result.paymentSizes.filter((p) => p.contributorId === query.contributorId);
  }

  return result;
}
