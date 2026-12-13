import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { withRequestId } from "@/lib/http/with-request-id";
import { runCleanup } from "@/lib/cron/cleanup";

/** Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; any other caller gets 401. */
function isAuthorized(req: NextRequest): boolean {
  return req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`;
}

export const GET = withRequestId(async (req, { log }) => {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runCleanup(db);
  log.info(result, "cron cleanup completed");
  return NextResponse.json(result);
});
