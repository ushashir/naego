import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { parsePagination, parseSort, paginatedResponse } from "@/lib/http/pagination";
import { listTransactions, createTransaction } from "@/lib/funds/transactions";
import { CreateTransactionSchema, TransactionFilterSchema } from "@/lib/schemas/transaction";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireUser();

  const pagination = parsePagination(req.nextUrl.searchParams);
  const sort = parseSort(req.nextUrl.searchParams, ["valueDate", "amount"] as const, "valueDate");
  const sp = req.nextUrl.searchParams;
  const filter = TransactionFilterSchema.parse({
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    contributorId: sp.get("contributorId") ?? undefined,
    type: sp.get("type") ?? undefined,
    earmarkId: sp.get("earmarkId") ?? undefined,
    minAmount: sp.get("minAmount") ?? undefined,
    maxAmount: sp.get("maxAmount") ?? undefined,
  });

  const { items, total } = await listTransactions(db, session, params.fundId, { ...pagination, filter, sort });
  return jsonResponse(paginatedResponse(items, total, pagination));
});

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const idempotencyKey = req.headers.get("idempotency-key");
  const input = CreateTransactionSchema.parse(await req.json());
  const transaction = await createTransaction(db, session, params.fundId, input, idempotencyKey);
  return jsonResponse(transaction, { status: 201 });
});
