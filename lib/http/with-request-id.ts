import type { NextRequest } from "next/server";
import { randomUUID } from "crypto";
import { childLogger } from "@/lib/logger";
import type { Logger } from "pino";

export type RouteContext = {
  requestId: string;
  log: Logger;
};

type RouteHandler = (
  req: NextRequest,
  ctx: RouteContext,
) => Promise<Response> | Response;

/**
 * Wraps a route handler so every request gets a request id (forwarded from
 * the x-request-id header if the caller sent one, otherwise generated), a
 * pino child logger bound to that id, and a log line on completion. The
 * same id is echoed back on the response and is what audit log rows and
 * error bodies carry, so one request can be traced across all three.
 */
export function withRequestId(handler: RouteHandler) {
  return async (req: NextRequest): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const log = childLogger({ requestId });
    const startedAt = Date.now();

    const res = await handler(req, { requestId, log });
    res.headers.set("x-request-id", requestId);

    log.info(
      {
        method: req.method,
        path: req.nextUrl.pathname,
        status: res.status,
        durationMs: Date.now() - startedAt,
      },
      "request completed",
    );

    return res;
  };
}
