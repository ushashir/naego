import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { listFundMembers, grantFundMember } from "@/lib/funds/members";
import { GrantFundMemberSchema } from "@/lib/schemas/fund";

type Params = { fundId: string };

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireAdmin();
  const members = await listFundMembers(db, session, params.fundId);
  return jsonResponse({ items: members, total: members.length, page: 1, pageSize: members.length });
});

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const { userId } = GrantFundMemberSchema.parse(await req.json());
  const member = await grantFundMember(db, session, params.fundId, userId);
  return jsonResponse(member, { status: 201 });
});
