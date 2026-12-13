import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { NotFoundError, ConflictError, ForbiddenError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import { toJsonSafe } from "@/lib/db/json-safe";
import { hashRequestBody, IDEMPOTENCY_KEY_TTL_MS } from "@/lib/http/idempotency";
import type { PaginationParams } from "@/lib/http/pagination";
import type { FundSettings } from "@/lib/schemas/fund";
import type { CreateTransactionInput, UpdateTransactionInput, TransactionFilter } from "@/lib/schemas/transaction";

/** See lib/funds/funds.ts's top comment for why db/session are explicit parameters here. */

type TransactionRow = {
  id: string;
  type: string;
  amount: bigint;
  direction: string | null;
  earmarkId: string | null;
};

/** OpeningBalance/Contribution/Interest add, Withdrawal subtracts, Adjustment follows `direction`; earmark rows don't touch the core pot (docs/DATA-MODEL.md section 7). Exported for lib/analytics, which needs the same per-transaction core delta. */
export function signedCoreAmount(t: Pick<TransactionRow, "type" | "amount" | "direction">): bigint {
  switch (t.type) {
    case "OpeningBalance":
    case "Contribution":
    case "Interest":
      return t.amount;
    case "Withdrawal":
      return -t.amount;
    case "Adjustment":
      return t.direction === "Credit" ? t.amount : -t.amount;
    default:
      return 0n;
  }
}

async function coreBalance(tx: PrismaClient, fundId: string, excludeId?: string): Promise<bigint> {
  const rows = await tx.transaction.findMany({
    where: { fundId, id: excludeId ? { not: excludeId } : undefined },
    select: { type: true, amount: true, direction: true },
  });
  return rows.reduce((sum, t) => sum + signedCoreAmount(t), 0n);
}

/** Only EarmarkDeposit/EarmarkRelease rows ever carry an earmarkId (the type-shape CHECK constraint), so every matching row is one of those two. */
async function earmarkBalance(tx: PrismaClient, earmarkId: string, excludeId?: string): Promise<bigint> {
  const rows = await tx.transaction.findMany({
    where: { earmarkId, id: excludeId ? { not: excludeId } : undefined },
    select: { type: true, amount: true },
  });
  return rows.reduce((sum, t) => sum + (t.type === "EarmarkDeposit" ? t.amount : -t.amount), 0n);
}

/**
 * TXN-7's overdraft guard: a Withdrawal or EarmarkRelease that would
 * take its balance below zero is rejected unless the fund's settings
 * allow it. Checked on create and on update (an edit can just as well
 * push a withdrawal's amount up past the available balance); not
 * re-checked on delete or restore, which only ever move the balance
 * back toward where it was before the guarded transaction existed.
 */
async function assertNoOverdraft(
  tx: PrismaClient,
  fund: { id: string; settings: Prisma.JsonValue },
  input: { type: string; amount: bigint; earmarkId?: string },
  excludeId?: string,
): Promise<void> {
  const settings = fund.settings as FundSettings;
  if (settings.allowOverdraft) return;

  if (input.type === "Withdrawal") {
    const balance = await coreBalance(tx, fund.id, excludeId);
    if (balance - input.amount < 0n) {
      throw new ConflictError("This withdrawal would take the fund's core balance below zero.");
    }
  } else if (input.type === "EarmarkRelease" && input.earmarkId) {
    const balance = await earmarkBalance(tx, input.earmarkId, excludeId);
    if (balance - input.amount < 0n) {
      throw new ConflictError("This release would take the earmark's balance below zero.");
    }
  }
}

function transactionFields(input: CreateTransactionInput | UpdateTransactionInput) {
  return {
    type: input.type,
    amount: input.amount,
    direction: input.direction,
    valueDate: new Date(input.valueDate),
    dateApproximate: input.dateApproximate,
    contributorId: input.contributorId,
    earmarkId: input.earmarkId,
    category: input.category,
    note: input.note,
    reference: input.reference,
    attachmentKey: input.attachmentKey,
  };
}

export type ListTransactionsOptions = PaginationParams & {
  filter?: TransactionFilter;
  sort?: { field: "valueDate" | "amount"; direction: "asc" | "desc" };
};

/**
 * Running balance is a property of the whole ledger, not of whatever
 * filter is currently applied (like a bank statement: narrowing which
 * rows are shown doesn't change the balance each row actually had), so
 * this fetches every non-deleted transaction for the fund, computes
 * the running core balance in chronological order once, then filters,
 * sorts, and paginates on top of that. Fine at the volumes a single
 * fund's ledger actually reaches; docs/PRD.md's 10,000-row performance
 * budget is for the analytics query (PR 6), not this page.
 */
export async function listTransactions(db: PrismaClient, session: AccessTokenPayload, fundId: string, options: ListTransactionsOptions) {
  await assertFundAccess(db, session, fundId);

  const all = await db.transaction.findMany({
    where: { fundId },
    orderBy: [{ valueDate: "asc" }, { id: "asc" }],
  });

  let runningBalance = 0n;
  const withBalance = all.map((t) => {
    runningBalance += signedCoreAmount(t);
    return { ...t, runningBalance };
  });

  const filter = options.filter ?? {};
  let filtered = withBalance.filter((t) => {
    if (filter.from && t.valueDate < new Date(filter.from)) return false;
    if (filter.to && t.valueDate > new Date(filter.to)) return false;
    if (filter.contributorId && t.contributorId !== filter.contributorId) return false;
    if (filter.type && t.type !== filter.type) return false;
    if (filter.earmarkId && t.earmarkId !== filter.earmarkId) return false;
    if (filter.minAmount !== undefined && t.amount < filter.minAmount) return false;
    if (filter.maxAmount !== undefined && t.amount > filter.maxAmount) return false;
    return true;
  });

  const sortField = options.sort?.field ?? "valueDate";
  const sortDirection = options.sort?.direction ?? "desc";
  filtered = filtered.sort((a, b) => {
    const cmp = sortField === "amount" ? Number(a.amount - b.amount) : a.valueDate.getTime() - b.valueDate.getTime();
    return sortDirection === "asc" ? cmp : -cmp;
  });

  const total = filtered.length;
  const items = filtered.slice(options.skip, options.skip + options.take);
  return { items, total };
}

async function requireFund(db: PrismaClient, fundId: string) {
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");
  return fund;
}

async function requireTransaction(db: PrismaClient, fundId: string, transactionId: string) {
  const existing = await db.transaction.findFirst({ where: { id: transactionId, fundId } });
  if (!existing) throw new NotFoundError("Transaction not found.");
  return existing;
}

export async function createTransaction(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  input: CreateTransactionInput,
  idempotencyKey: string | null,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const fund = await requireFund(db, fundId);

  if (idempotencyKey) {
    const existing = await db.idempotencyKey.findUnique({ where: { key: idempotencyKey } });
    if (existing) {
      if (existing.userId !== session.sub || existing.requestHash !== hashRequestBody(input)) {
        throw new ConflictError("This Idempotency-Key was already used with a different request.");
      }
      return existing.responseJson as unknown as Awaited<ReturnType<typeof insertTransaction>>;
    }
  }

  async function insertTransaction(tx: PrismaClient) {
    await tx.$queryRaw`SELECT id FROM "Fund" WHERE id = ${fundId}::uuid FOR UPDATE`;
    await assertNoOverdraft(tx, fund, input);

    const created = await tx.transaction.create({ data: { fundId, ...transactionFields(input), createdBy: session.sub } });
    await recordAudit(tx, { model: "Transaction", kind: "create", entityId: created.id, before: null, after: created });

    if (idempotencyKey) {
      await tx.idempotencyKey.create({
        data: {
          key: idempotencyKey,
          userId: session.sub,
          requestHash: hashRequestBody(input),
          responseJson: toJsonSafe(created) as Prisma.InputJsonValue,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_KEY_TTL_MS),
        },
      });
    }
    return created;
  }

  try {
    return await db.$transaction((tx) => insertTransaction(tx as unknown as PrismaClient));
  } catch (err) {
    // A concurrent request with the same Idempotency-Key committed
    // first (the IdempotencyKey table's primary key rejected ours,
    // rolling back this whole transaction, including our Transaction
    // insert); replay its stored response instead of erroring, so two
    // simultaneous replays still produce exactly one row either way.
    if (idempotencyKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await db.idempotencyKey.findUniqueOrThrow({ where: { key: idempotencyKey } });
      return existing.responseJson as unknown as Awaited<ReturnType<typeof insertTransaction>>;
    }
    throw err;
  }
}

export async function updateTransaction(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  transactionId: string,
  input: UpdateTransactionInput,
  expectedVersion: number,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const fund = await requireFund(db, fundId);
  const existing = await requireTransaction(db, fundId, transactionId);

  return db.$transaction(async (txRaw) => {
    const tx = txRaw as unknown as PrismaClient;
    await tx.$queryRaw`SELECT id FROM "Fund" WHERE id = ${fundId}::uuid FOR UPDATE`;
    await assertNoOverdraft(tx, fund, input, transactionId);

    const result = await tx.transaction.updateMany({
      where: { id: transactionId, version: expectedVersion },
      data: { ...transactionFields(input), updatedBy: session.sub, version: { increment: 1 } },
    });
    if (result.count === 0) {
      const current = await tx.transaction.findUniqueOrThrow({ where: { id: transactionId } });
      throw new ConflictError(
        "This transaction was changed by someone else. Reload and try again.",
        `Current version is ${current.version}.`,
      );
    }
    const after = await tx.transaction.findUniqueOrThrow({ where: { id: transactionId } });
    await recordAudit(tx, { model: "Transaction", kind: "update", entityId: transactionId, before: existing, after });
    return after;
  });
}

export async function deleteTransaction(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  transactionId: string,
  reason: string,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await requireTransaction(db, fundId, transactionId);

  return db.$transaction(async (tx) => {
    const deleted = await tx.transaction.update({
      where: { id: transactionId },
      data: { deletedAt: new Date(), deletedBy: session.sub, deleteReason: reason },
    });
    await recordAudit(tx, { model: "Transaction", kind: "update", entityId: transactionId, before: existing, after: deleted });
    return deleted;
  });
}

export async function restoreTransaction(db: PrismaClient, session: AccessTokenPayload, fundId: string, transactionId: string) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.transaction.findFirst({ where: { id: transactionId, fundId, deletedAt: { not: null } } });
  if (!existing) throw new NotFoundError("Deleted transaction not found.");

  return db.$transaction(async (tx) => {
    // deletedAt must be named explicitly here (the row's current state
    // is non-null): an unnamed `where` gets the soft-delete extension's
    // default `deletedAt: null` merged in, which would match nothing.
    const restored = await tx.transaction.update({
      where: { id: transactionId, deletedAt: { not: null } },
      data: { deletedAt: null, deletedBy: null, deleteReason: null, updatedBy: session.sub },
    });
    await recordAudit(tx, { model: "Transaction", kind: "update", entityId: transactionId, before: existing, after: restored });
    return restored;
  });
}

/** Points a transaction at its uploaded receipt's Blob key (or clears it); the upload/delete itself is lib/blob.ts's concern. */
export async function setTransactionReceipt(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  transactionId: string,
  attachmentKey: string | null,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await requireTransaction(db, fundId, transactionId);

  return db.$transaction(async (tx) => {
    const updated = await tx.transaction.update({ where: { id: transactionId }, data: { attachmentKey, updatedBy: session.sub } });
    await recordAudit(tx, { model: "Transaction", kind: "update", entityId: transactionId, before: existing, after: updated });
    return updated;
  });
}
