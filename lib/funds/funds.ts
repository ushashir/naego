import type { PrismaClient } from "@prisma/client";
import { assertFundAccess } from "@/lib/auth/fund-access";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import { DEFAULT_FUND_SETTINGS, type CreateFundInput, type UpdateFundInput, type FundSettings } from "@/lib/schemas/fund";

/**
 * Every function here takes `db` and `session` explicitly, rather than
 * importing lib/db.ts's singleton and calling requireAdmin()/
 * requireFundMember() itself: those depend on next/headers' cookies(),
 * which only works inside a real Next.js request, so a route handler
 * or server action resolves the session first (as it already has to,
 * to decide what to call) and passes it in. This also lets a plain
 * integration test pass a test database client and a constructed
 * session object, with no Next.js request in sight. See lib/db.ts's
 * `db` export for why the parameter type is plain `PrismaClient`.
 */

export type ListFundsOptions = {
  includeArchived?: boolean;
  skip?: number;
  take?: number;
  orderBy?: { field: "name" | "startDate"; direction: "asc" | "desc" };
};

export async function listVisibleFunds(db: PrismaClient, session: AccessTokenPayload, options: ListFundsOptions = {}) {
  const statusFilter = options.includeArchived ? {} : { status: "Active" as const };
  const orderBy = { [options.orderBy?.field ?? "name"]: options.orderBy?.direction ?? "asc" };

  const where =
    session.role === "Admin" ? statusFilter : { ...statusFilter, members: { some: { userId: session.sub } } };

  const [items, total] = await Promise.all([
    db.fund.findMany({ where, orderBy, skip: options.skip, take: options.take }),
    db.fund.count({ where }),
  ]);
  return { items, total };
}

/**
 * Throws 403 (not 404) for a fund a non-admin caller isn't a member
 * of, before this ever checks whether it exists, so a Viewer can't
 * tell a fund they don't belong to from one that was never there
 * (docs/SECURITY.md's threat model).
 */
export async function getFund(db: PrismaClient, session: AccessTokenPayload, fundId: string) {
  await assertFundAccess(db, session, fundId);
  const fund = await db.fund.findUnique({ where: { id: fundId } });
  if (!fund) throw new NotFoundError("Fund not found.");
  return fund;
}

export async function createFund(db: PrismaClient, session: AccessTokenPayload, input: CreateFundInput) {
  if (session.role !== "Admin") throw new ForbiddenError();

  return db.$transaction(async (tx) => {
    const created = await tx.fund.create({
      data: {
        name: input.name,
        institution: input.institution,
        description: input.description,
        currency: input.currency,
        style: input.style,
        startDate: new Date(input.startDate),
        settings: { ...DEFAULT_FUND_SETTINGS, ...input.settings },
        createdBy: session.sub,
      },
    });
    await recordAudit(tx, { model: "Fund", kind: "create", entityId: created.id, before: null, after: created });
    return created;
  });
}

export async function updateFund(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  input: UpdateFundInput,
  expectedVersion: number,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.fund.findUnique({ where: { id: fundId } });
  if (!existing) throw new NotFoundError("Fund not found.");

  return db.$transaction(async (tx) => {
    const result = await tx.fund.updateMany({
      where: { id: fundId, version: expectedVersion },
      data: {
        name: input.name,
        institution: input.institution,
        description: input.description,
        currency: input.currency,
        style: input.style,
        startDate: new Date(input.startDate),
        settings: { ...(existing.settings as FundSettings), ...input.settings },
        version: { increment: 1 },
        updatedBy: session.sub,
      },
    });
    if (result.count === 0) {
      const current = await tx.fund.findUniqueOrThrow({ where: { id: fundId } });
      throw new ConflictError(
        "This fund was changed by someone else. Reload and try again.",
        `Current version is ${current.version}.`,
      );
    }
    const after = await tx.fund.findUniqueOrThrow({ where: { id: fundId } });
    await recordAudit(tx, { model: "Fund", kind: "update", entityId: fundId, before: existing, after });
    return after;
  });
}

export async function archiveFund(
  db: PrismaClient,
  session: AccessTokenPayload,
  fundId: string,
  expectedVersion: number,
) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const existing = await db.fund.findUnique({ where: { id: fundId } });
  if (!existing) throw new NotFoundError("Fund not found.");

  return db.$transaction(async (tx) => {
    const result = await tx.fund.updateMany({
      where: { id: fundId, version: expectedVersion },
      data: { status: "Archived", version: { increment: 1 }, updatedBy: session.sub },
    });
    if (result.count === 0) {
      const current = await tx.fund.findUniqueOrThrow({ where: { id: fundId } });
      throw new ConflictError(
        "This fund was changed by someone else. Reload and try again.",
        `Current version is ${current.version}.`,
      );
    }
    const after = await tx.fund.findUniqueOrThrow({ where: { id: fundId } });
    await recordAudit(tx, { model: "Fund", kind: "update", entityId: fundId, before: existing, after });
    return after;
  });
}
