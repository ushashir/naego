import type { PrismaClient, Prisma } from "@prisma/client";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import type { PaginationParams } from "@/lib/http/pagination";
import type { AuditLogFilter } from "@/lib/schemas/audit-log";

/**
 * LOG-4: an Admin sees every actor's actions; a Viewer only ever sees
 * their own, regardless of what `actorUserId` they pass in the filter
 * - this overrides it rather than merely defaulting it, so a Viewer
 * can't widen their own view by passing someone else's id.
 */
export async function listAuditLogs(
  db: PrismaClient,
  session: AccessTokenPayload,
  filter: AuditLogFilter,
  pagination: PaginationParams,
) {
  const where: Prisma.AuditLogWhereInput = {
    fundId: filter.fundId,
    entityType: filter.entityType,
    entityId: filter.entityId,
    actorUserId: session.role === "Admin" ? filter.actorUserId : session.sub,
    occurredAt: {
      gte: filter.from ? new Date(filter.from) : undefined,
      lte: filter.to ? new Date(`${filter.to}T23:59:59.999Z`) : undefined,
    },
  };

  const [items, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { occurredAt: "desc" }, skip: pagination.skip, take: pagination.take }),
    db.auditLog.count({ where }),
  ]);
  return { items, total };
}
