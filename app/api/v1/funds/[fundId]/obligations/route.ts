import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { listObligations, createObligation } from "@/lib/funds/obligations";
import { CreateObligationSchema } from "@/lib/schemas/obligation";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireUser();
  const obligations = await listObligations(db, session, params.fundId);
  return jsonResponse({ items: obligations, total: obligations.length, page: 1, pageSize: obligations.length });
});

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = CreateObligationSchema.parse(await req.json());
  const obligation = await createObligation(db, session, params.fundId, input);
  return jsonResponse(obligation, { status: 201 });
});
