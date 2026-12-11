import { NextResponse } from "next/server";
import { withRequestId } from "@/lib/http/with-request-id";

export const GET = withRequestId(() => {
  return NextResponse.json({ status: "ok" });
});
