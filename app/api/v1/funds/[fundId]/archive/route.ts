import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { parseIfMatchVersion } from "@/lib/http/if-match";
import { archiveFund } from "@/lib/funds/funds";

type Params = { fundId: string };

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const version = parseIfMatchVersion(req.headers.get("if-match"));
  const fund = await archiveFund(db, session, params.fundId, version);
  return jsonResponse(fund);
});
