import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { closeEarmark } from "@/lib/funds/earmarks";

type Params = { fundId: string; earmarkId: string };

export const POST = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireAdmin();
  const earmark = await closeEarmark(db, session, params.fundId, params.earmarkId);
  return jsonResponse(earmark);
});
