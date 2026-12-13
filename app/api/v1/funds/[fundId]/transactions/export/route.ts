import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { exportTransactionsCsv } from "@/lib/funds/export";
import { TransactionFilterSchema } from "@/lib/schemas/transaction";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireUser();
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

  const csv = await exportTransactionsCsv(db, session, params.fundId, filter);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${params.fundId}-transactions.csv"`,
    },
  });
});
