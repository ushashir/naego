import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { listReconciliations, createReconciliation } from "@/lib/funds/reconciliations";
import { CreateReconciliationSchema } from "@/lib/schemas/reconciliation";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireUser();
  const reconciliations = await listReconciliations(db, session, params.fundId);
  return jsonResponse({ items: reconciliations, total: reconciliations.length, page: 1, pageSize: reconciliations.length });
});

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = CreateReconciliationSchema.parse(await req.json());
  const reconciliation = await createReconciliation(db, session, params.fundId, input);
  return jsonResponse(reconciliation, { status: 201 });
});
