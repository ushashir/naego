import { AsyncLocalStorage } from "node:async_hooks";

export type AuditContext = {
  actorUserId: string | null;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
};

const SYSTEM_CONTEXT: AuditContext = {
  actorUserId: null,
  requestId: "system",
  ip: null,
  userAgent: null,
};

const storage = new AsyncLocalStorage<AuditContext>();

/**
 * Runs fn with the given actor/request info available to the audit
 * extension for every write it makes while fn is running. A route handler
 * (from PR 3 onward) calls this once, with the signed-in user and the
 * request id from withRequestId, around its own logic.
 */
export function runWithAuditContext<T>(context: AuditContext, fn: () => T): T {
  return storage.run(context, fn);
}

/**
 * Falls back to a "system" actor (null user, requestId "system") outside
 * any runWithAuditContext call, e.g. prisma/seed.ts, so audit rows written
 * during seeding are still valid and clearly distinguishable from a real
 * user's actions.
 */
export function getAuditContext(): AuditContext {
  return storage.getStore() ?? SYSTEM_CONTEXT;
}
