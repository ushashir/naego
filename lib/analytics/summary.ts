import type { PrismaClient } from "@prisma/client";
import { signedCoreAmount } from "@/lib/funds/transactions";

export type FundSummary = { balance: bigint; lastActivityDate: Date | null };

/**
 * A cheap per-fund balance + last-activity date for the home page's
 * fund list (docs/PRD.md section 8), separate from the full analytics
 * response: the home page lists every visible fund, so running the
 * whole getAnalytics computation per row would be wasteful. Uses the
 * query builder (not a raw SQL SUM) so it goes through the soft-delete
 * extension automatically and avoids Postgres's NUMERIC-vs-bigint
 * deserialization for an aggregate SUM.
 */
export async function getFundSummary(db: PrismaClient, fundId: string): Promise<FundSummary> {
  const [coreRows, deposits, releases, latest] = await Promise.all([
    db.transaction.findMany({ where: { fundId }, select: { type: true, amount: true, direction: true } }),
    db.transaction.aggregate({ where: { fundId, type: "EarmarkDeposit" }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { fundId, type: "EarmarkRelease" }, _sum: { amount: true } }),
    db.transaction.findFirst({ where: { fundId }, orderBy: { valueDate: "desc" }, select: { valueDate: true } }),
  ]);

  const core = coreRows.reduce((sum, t) => sum + signedCoreAmount(t), 0n);
  const earmarkTotal = (deposits._sum.amount ?? 0n) - (releases._sum.amount ?? 0n);
  return { balance: core + earmarkTotal, lastActivityDate: latest?.valueDate ?? null };
}
