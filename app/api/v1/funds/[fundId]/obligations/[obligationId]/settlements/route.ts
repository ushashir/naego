import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { settleObligation } from "@/lib/funds/obligations";
import { SettleObligationSchema } from "@/lib/schemas/obligation";

type Params = { fundId: string; obligationId: string };

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = SettleObligationSchema.parse(await req.json());
  const result = await settleObligation(db, session, params.fundId, params.obligationId, input);
  return jsonResponse(result, { status: 201 });
});
