import { Prisma } from "@prisma/client";
import { SOFT_DELETE_MODELS } from "./constants";
import { getAuditContext } from "./audit-context";
import { toJsonSafe } from "./json-safe";

type Row = Record<string, unknown> | null;

/**
 * A plain PrismaClient's `auditLog.create` and an extended one's (e.g.
 * with the soft-delete extension applied) are both structurally generic
 * over Prisma's internal ExtArgs, which TypeScript will not match
 * against `Prisma.TransactionClient` or `PrismaClient` across different
 * extension instantiations (tried and rejected). This narrower,
 * hand-written shape is what both actually satisfy.
 */
type AuditLogWriter = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see comment above
  auditLog: { create: (args: { data: any }) => Promise<unknown> };
};

export type WriteKind = "create" | "update" | "delete";

/**
 * Tells a soft delete or restore (both implemented as a plain `update`,
 * per docs/FLOWS.md section 5) apart from a normal edit, by comparing
 * deletedAt before and after.
 */
export function classifyAction(model: string, kind: WriteKind, before: Row, after: Row): string {
  if (kind === "create") return `${model}.create`;
  if (kind === "delete") return `${model}.delete`;

  if (SOFT_DELETE_MODELS.has(model as Prisma.ModelName)) {
    const wasDeleted = Boolean(before?.deletedAt);
    const isDeleted = Boolean(after?.deletedAt);
    if (!wasDeleted && isDeleted) return `${model}.delete`;
    if (wasDeleted && !isDeleted) return `${model}.restore`;
  }

  return `${model}.update`;
}

/** `Fund` rows carry their own id as the relevant fund; everything else carries `fundId`. */
export function extractFundId(model: string, record: Row): string | null {
  if (!record) return null;
  if (model === "Fund") return (record.id as string | undefined) ?? null;
  return (record.fundId as string | undefined) ?? null;
}

type InsertAuditRowInput = {
  action: string;
  entityType: string;
  entityId: string | null;
  fundId: string | null;
  before: Row;
  after: Row;
  /** Overrides the ambient audit context's actor, e.g. a just-completed sign-in. */
  actorUserId?: string | null;
};

async function insertAuditRow(tx: AuditLogWriter, input: InsertAuditRowInput): Promise<void> {
  const ctx = getAuditContext();
  await tx.auditLog.create({
    data: {
      actorUserId: input.actorUserId !== undefined ? input.actorUserId : ctx.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      fundId: input.fundId,
      beforeJson: input.before === null ? Prisma.DbNull : (toJsonSafe(input.before) as Prisma.InputJsonValue),
      afterJson: input.after === null ? Prisma.DbNull : (toJsonSafe(input.after) as Prisma.InputJsonValue),
      requestId: ctx.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    },
  });
}

export type RecordAuditInput = {
  model: string;
  kind: WriteKind;
  entityId: string | null;
  before: Row;
  after: Row;
};

/**
 * Inserts one AuditLog row for a CRUD write a handler just made, with its
 * action name derived from the model and the before/after shape (see
 * classifyAction). Call this with the SAME `tx` handle used for the
 * write itself, inside one `prisma.$transaction(async (tx) => {
 * ...write...; await recordAudit(tx, ...) })`, so the write and its
 * audit row commit together or not at all (ADR 0006). A client
 * extension was tried first and rejected: Prisma's query-extension
 * `this`/`getExtensionContext(this)` does not expose sibling model
 * delegates in this version, and a closed-over client reference is not
 * transaction-scoped, so a nested insert through either one survives a
 * rolled-back transaction, verified by hand against a real Postgres
 * instance before writing this.
 */
export async function recordAudit(
  tx: AuditLogWriter,
  { model, kind, entityId, before, after }: RecordAuditInput,
): Promise<void> {
  await insertAuditRow(tx, {
    action: classifyAction(model, kind, before, after),
    entityType: model,
    entityId,
    fundId: extractFundId(model, after ?? before),
    before,
    after: kind === "delete" ? null : after,
  });
}

export type RecordRawAuditInput = {
  action: string;
  entityType: string;
  entityId: string | null;
  fundId?: string | null;
  before?: Row;
  after?: Row;
  actorUserId?: string | null;
};

/**
 * Like recordAudit, but for events that aren't a plain CRUD write on one
 * row and so don't fit classifyAction's naming, e.g. "SignIn.success" or
 * "RefreshToken.reuseDetected" (docs/FLOWS.md sections 1-2): the caller
 * names the action directly.
 */
export async function recordRawAudit(
  tx: AuditLogWriter,
  { action, entityType, entityId, fundId, before, after, actorUserId }: RecordRawAuditInput,
): Promise<void> {
  await insertAuditRow(tx, {
    action,
    entityType,
    entityId,
    fundId: fundId ?? null,
    before: before ?? null,
    after: after ?? null,
    actorUserId,
  });
}
