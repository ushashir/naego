import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { parseIfMatchVersion } from "@/lib/http/if-match";
import { updateTransaction, deleteTransaction } from "@/lib/funds/transactions";
import { UpdateTransactionSchema, DeleteTransactionSchema } from "@/lib/schemas/transaction";

type Params = { fundId: string; transactionId: string };

export const PUT = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const version = parseIfMatchVersion(req.headers.get("if-match"));
  const input = UpdateTransactionSchema.parse(await req.json());
  const transaction = await updateTransaction(db, session, params.fundId, params.transactionId, input, version);
  return jsonResponse(transaction);
});

export const DELETE = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const { reason } = DeleteTransactionSchema.parse(await req.json());
  await deleteTransaction(db, session, params.fundId, params.transactionId, reason);
  return new Response(null, { status: 204 });
});
