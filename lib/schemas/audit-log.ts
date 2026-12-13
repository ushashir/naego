import { z } from "zod";

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");

export const AuditLogFilterSchema = z.object({
  fundId: z.string().uuid().optional(),
  entityType: z.string().optional(),
  entityId: z.string().uuid().optional(),
  actorUserId: z.string().uuid().optional(),
  from: ISO_DATE.optional(),
  to: ISO_DATE.optional(),
});
export type AuditLogFilter = z.infer<typeof AuditLogFilterSchema>;
