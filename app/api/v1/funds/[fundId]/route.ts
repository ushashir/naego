import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { parseIfMatchVersion } from "@/lib/http/if-match";
import { getFund, updateFund } from "@/lib/funds/funds";
import { UpdateFundSchema } from "@/lib/schemas/fund";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireUser();
  const fund = await getFund(db, session, params.fundId);
  return jsonResponse(fund);
});

export const PUT = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const version = parseIfMatchVersion(req.headers.get("if-match"));
  const input = UpdateFundSchema.parse(await req.json());
  const fund = await updateFund(db, session, params.fundId, input, version);
  return jsonResponse(fund);
});
