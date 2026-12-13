import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { revokeFundMember } from "@/lib/funds/members";

type Params = { fundId: string; userId: string };

export const DELETE = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireAdmin();
  await revokeFundMember(db, session, params.fundId, params.userId);
  return new NextResponse(null, { status: 204 });
});
