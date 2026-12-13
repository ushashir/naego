import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { restoreTransaction } from "@/lib/funds/transactions";

type Params = { fundId: string; transactionId: string };

export const POST = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireAdmin();
  const transaction = await restoreTransaction(db, session, params.fundId, params.transactionId);
  return jsonResponse(transaction);
});
