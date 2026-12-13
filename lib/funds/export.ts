import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { toCsvRow } from "@/lib/csv";
import type { TransactionFilter } from "@/lib/schemas/transaction";
import { listTransactions } from "./transactions";

const HEADER = ["date", "type", "contributor", "category", "note", "reference", "amount", "direction", "runningBalance"];

/** listTransactions paginates in memory (see its own comment); a huge `take` means "everything." */
const EVERYTHING = Number.MAX_SAFE_INTEGER;

/**
 * RPT-1: the same filters (and the same listTransactions call, so the
 * same running balance) as the ledger page, so an export can never
 * show a different number than the UI it was exported from.
 */
export async function exportTransactionsCsv(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  filter: TransactionFilter,
): Promise<string> {
  await assertFundAccess(db, session, fundId);

  const contributors = await db.contributor.findMany({ where: { fundId }, select: { id: true, displayName: true } });
  const nameById = new Map(contributors.map((c) => [c.id, c.displayName]));

  const { items } = await listTransactions(db, session, fundId, { filter, page: 1, pageSize: EVERYTHING, skip: 0, take: EVERYTHING });

  const lines = [toCsvRow(HEADER)];
  for (const t of items) {
    lines.push(
      toCsvRow([
        t.valueDate.toISOString().slice(0, 10),
        t.type,
        t.contributorId ? nameById.get(t.contributorId) ?? "" : "",
        t.category ?? "",
        t.note ?? "",
        t.reference ?? "",
        t.amount.toString(),
        t.direction ?? "",
        t.runningBalance.toString(),
      ]),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
