import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { updateUser } from "@/lib/users/users";
import { UpdateUserSchema } from "@/lib/schemas/user";

type Params = { userId: string };

export const PATCH = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const input = UpdateUserSchema.parse(await req.json());
  const user = await updateUser(db, session, params.userId, input);
  return jsonResponse(user);
});
