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

export type RecordAuditInput = {
  model: string;
  kind: WriteKind;
  entityId: string | null;
  before: Row;
  after: Row;
};

/**
 * Inserts one AuditLog row for a write a handler just made. Call this
 * with the SAME `tx` handle used for the write itself, inside one
 * `prisma.$transaction(async (tx) => { ...write...; await recordAudit(tx,
 * ...) })`, so the write and its audit row commit together or not at all
 * (ADR 0006). A client extension was tried first and rejected: Prisma's
 * query-extension `this`/`getExtensionContext(this)` does not expose
 * sibling model delegates in this version, and a closed-over client
 * reference is not transaction-scoped, so a nested insert through either
 * one survives a rolled-back transaction, verified by hand against a
 * real Postgres instance before writing this.
 */
export async function recordAudit(
  tx: AuditLogWriter,
  { model, kind, entityId, before, after }: RecordAuditInput,
): Promise<void> {
  const ctx = getAuditContext();
  const action = classifyAction(model, kind, before, after);
  const fundId = extractFundId(model, after ?? before);

  await tx.auditLog.create({
    data: {
      actorUserId: ctx.actorUserId,
      action,
      entityType: model,
      entityId,
      fundId,
      beforeJson: before === null ? Prisma.DbNull : (toJsonSafe(before) as Prisma.InputJsonValue),
      afterJson:
        kind === "delete" || after === null ? Prisma.DbNull : (toJsonSafe(after) as Prisma.InputJsonValue),
      requestId: ctx.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    },
  });
}
