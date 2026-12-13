import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { childLogger } from "@/lib/logger";
import { handleError } from "./handle-error";
import { runWithAuditContext } from "@/lib/db/audit-context";
import { verifyAccessToken } from "@/lib/auth/tokens";
import { ACCESS_COOKIE } from "@/lib/auth/session";

export type ApiContext<P = Record<string, never>> = { requestId: string; log: Logger; params: P };
type ApiHandler<P> = (req: NextRequest, ctx: ApiContext<P>) => Promise<Response> | Response;
type RouteContext<P> = { params: Promise<P> };

function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? "unknown";
}

/**
 * The wrapper every authenticated API route handler uses (health checks
 * use the lighter withRequestId instead). On top of what that gives:
 * catches a thrown error into handleError's Problem Details response,
 * runs the handler inside runWithAuditContext with the caller's ip,
 * user agent, and a best-effort actor id read straight from the access
 * cookie (not re-verified against requireAdmin/requireFundMember, which
 * the handler still calls for real enforcement; this is only so
 * recordAudit/recordRawAudit know who to attribute the write to), and
 * awaits Next.js 15's own (now async) route params for a dynamic route,
 * e.g. `[fundId]`, so the handler just reads ctx.params directly.
 */
export function withApiHandler<P = Record<string, never>>(handler: ApiHandler<P>) {
  return async (req: NextRequest, routeContext: RouteContext<P>): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const log = childLogger({ requestId });
    const startedAt = Date.now();

    const ip = clientIp(req);
    const userAgent = req.headers.get("user-agent");
    const accessToken = req.cookies.get(ACCESS_COOKIE)?.value;
    const session = accessToken ? await verifyAccessToken(accessToken) : null;
    const params = await routeContext.params;

    let res: Response;
    try {
      res = await runWithAuditContext({ actorUserId: session?.sub ?? null, requestId, ip, userAgent }, () =>
        handler(req, { requestId, log, params }),
      );
    } catch (err) {
      res = handleError(err, requestId);
    }

    res.headers.set("x-request-id", requestId);
    log.info(
      { method: req.method, path: req.nextUrl.pathname, status: res.status, durationMs: Date.now() - startedAt },
      "request completed",
    );
    return res;
  };
}
