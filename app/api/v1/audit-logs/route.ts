import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { parsePagination, paginatedResponse } from "@/lib/http/pagination";
import { listAuditLogs } from "@/lib/audit/query";
import { AuditLogFilterSchema } from "@/lib/schemas/audit-log";

export const GET = withApiHandler(async (req) => {
  const session = await requireUser();
  const sp = req.nextUrl.searchParams;
  const filter = AuditLogFilterSchema.parse({
    fundId: sp.get("fundId") ?? undefined,
    entityType: sp.get("entityType") ?? undefined,
    entityId: sp.get("entityId") ?? undefined,
    actorUserId: sp.get("actorUserId") ?? undefined,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
  });
  const pagination = parsePagination(sp);

  const { items, total } = await listAuditLogs(db, session, filter, pagination);
  return jsonResponse(paginatedResponse(items, total, pagination));
});
