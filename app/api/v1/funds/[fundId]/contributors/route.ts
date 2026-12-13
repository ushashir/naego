import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { listContributors, createContributor } from "@/lib/funds/contributors";
import { CreateContributorSchema } from "@/lib/schemas/contributor";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireUser();
  const contributors = await listContributors(db, session, params.fundId);
  return jsonResponse({ items: contributors, total: contributors.length, page: 1, pageSize: contributors.length });
});

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = CreateContributorSchema.parse(await req.json());
  const contributor = await createContributor(db, session, params.fundId, input);
  return jsonResponse(contributor, { status: 201 });
});
