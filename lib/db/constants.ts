import type { Prisma } from "@prisma/client";

/**
 * Models with deletedAt/deletedBy/deleteReason columns, per
 * docs/DATA-MODEL.md section 2. The soft-delete extension filters reads
 * on these by default; recordAudit (lib/db/audit.ts) uses this list to
 * tell a soft "delete" (an update that sets deletedAt) apart from a
 * normal edit.
 */
export const SOFT_DELETE_MODELS: ReadonlySet<Prisma.ModelName> = new Set([
  "Fund",
  "Contributor",
  "Earmark",
  "Transaction",
  "Obligation",
]);
