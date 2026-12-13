import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { paginatedResponse, parsePagination } from "@/lib/http/pagination";
import { listUsers, createUser } from "@/lib/users/users";
import { CreateUserSchema } from "@/lib/schemas/user";

export const GET = withApiHandler(async (req) => {
  const session = await requireAdmin();
  const pagination = parsePagination(req.nextUrl.searchParams);
  const { items, total } = await listUsers(db, session, pagination);
  return jsonResponse(paginatedResponse(items, total, pagination));
});

export const POST = withApiHandler(async (req) => {
  const session = await requireAdmin();
  const input = CreateUserSchema.parse(await req.json());
  const user = await createUser(db, session, input);
  return jsonResponse(user, { status: 201 });
});
