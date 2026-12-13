import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { updateContributor, deleteContributor } from "@/lib/funds/contributors";
import { UpdateContributorSchema, DeleteContributorSchema } from "@/lib/schemas/contributor";

type Params = { fundId: string; contributorId: string };

export const PUT = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = UpdateContributorSchema.parse(await req.json());
  const contributor = await updateContributor(db, session, params.fundId, params.contributorId, input);
  return jsonResponse(contributor);
});

export const DELETE = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const { reason } = DeleteContributorSchema.parse(await req.json());
  const contributor = await deleteContributor(db, session, params.fundId, params.contributorId, reason);
  return jsonResponse(contributor);
});
