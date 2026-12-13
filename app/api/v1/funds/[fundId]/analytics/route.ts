import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { getAnalytics } from "@/lib/analytics/query";
import { AnalyticsQuerySchema } from "@/lib/schemas/analytics";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireUser();
  const sp = req.nextUrl.searchParams;
  const query = AnalyticsQuerySchema.parse({
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    contributorId: sp.get("contributorId") ?? undefined,
  });

  const analytics = await getAnalytics(db, session, params.fundId, query);
  return jsonResponse(analytics);
});
