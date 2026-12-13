import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { runWithAuditContext } from "@/lib/db/audit-context";
import { getSession } from "@/lib/auth/session";
import { AppError } from "./errors";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * The server-action equivalent of withApiHandler: sets up the same
 * audit context (actor, request id, ip, user agent) so recordAudit and
 * recordRawAudit work identically whether a write came from the REST
 * API or from the app's own form. Unlike withApiHandler, this returns
 * a plain { ok, ... } result instead of an HTTP response: a typed
 * AppError becomes a message the calling form can show inline; any
 * other error is rethrown, which Next.js surfaces through the nearest
 * error boundary, since that's not something a form's own error state
 * should try to render.
 *
 * Not itself marked "use server": it takes a function argument, which
 * only a plain helper can do. The actual actions that forms call (e.g.
 * app/(app)/funds/actions.ts) have "use server" at the top of their
 * own file and call this internally.
 */
export async function runServerAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  const headerList = await headers();
  const ip = headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ?? headerList.get("x-real-ip") ?? "unknown";
  const userAgent = headerList.get("user-agent");
  const session = await getSession();
  const requestId = randomUUID();

  try {
    const data = await runWithAuditContext(
      { actorUserId: session?.sub ?? null, requestId, ip, userAgent },
      fn,
    );
    return { ok: true, data };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    throw err;
  }
}
