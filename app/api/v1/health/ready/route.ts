import { NextResponse } from "next/server";
import { withRequestId } from "@/lib/http/with-request-id";
import { prisma } from "@/lib/db";

export const GET = withRequestId(async (_req, { log }) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" });
  } catch (err) {
    log.error({ err }, "readiness check failed: database unreachable");
    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }
});
