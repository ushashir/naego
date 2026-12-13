import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { listEarmarks, createEarmark } from "@/lib/funds/earmarks";
import { CreateEarmarkSchema } from "@/lib/schemas/earmark";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireUser();
  const earmarks = await listEarmarks(db, session, params.fundId);
  return jsonResponse({ items: earmarks, total: earmarks.length, page: 1, pageSize: earmarks.length });
});

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = CreateEarmarkSchema.parse(await req.json());
  const earmark = await createEarmark(db, session, params.fundId, input);
  return jsonResponse(earmark, { status: 201 });
});
