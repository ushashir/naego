import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { updateEarmark } from "@/lib/funds/earmarks";
import { UpdateEarmarkSchema } from "@/lib/schemas/earmark";

type Params = { fundId: string; earmarkId: string };

export const PUT = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = UpdateEarmarkSchema.parse(await req.json());
  const earmark = await updateEarmark(db, session, params.fundId, params.earmarkId, input);
  return jsonResponse(earmark);
});
