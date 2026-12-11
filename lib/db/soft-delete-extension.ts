import { Prisma } from "@prisma/client";
import { SOFT_DELETE_MODELS } from "./constants";

const OPERATIONS_WITH_WHERE = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
  "upsert",
  "count",
  "aggregate",
  "groupBy",
]);

/**
 * For soft-deletable models (docs/DATA-MODEL.md section 2), every
 * operation that takes a `where` defaults to excluding deletedAt rows,
 * unless the caller's `where` already names `deletedAt` explicitly (e.g.
 * a restore flow finding a deleted row, or TXN-3's "show deleted" filter).
 * There is no separate soft-delete write path: a soft delete or restore
 * is a plain `update()` that sets or clears deletedAt/deletedBy/
 * deleteReason, exactly as shown in docs/FLOWS.md section 5.
 */
export const softDeleteExtension = Prisma.defineExtension({
  name: "naego-soft-delete",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!model || !SOFT_DELETE_MODELS.has(model) || !OPERATIONS_WITH_WHERE.has(operation)) {
          return query(args);
        }

        const typedArgs = args as { where?: Record<string, unknown> };
        const where = typedArgs.where ?? {};

        if (!Object.prototype.hasOwnProperty.call(where, "deletedAt")) {
          typedArgs.where = { ...where, deletedAt: null };
        }

        return query(typedArgs);
      },
    },
  },
});
