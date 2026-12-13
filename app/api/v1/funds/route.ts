import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { parsePagination, parseSort, paginatedResponse } from "@/lib/http/pagination";
import { listVisibleFunds, createFund } from "@/lib/funds/funds";
import { CreateFundSchema } from "@/lib/schemas/fund";

export const GET = withApiHandler(async (req) => {
  const session = await requireUser();
  const pagination = parsePagination(req.nextUrl.searchParams);
  const sort = parseSort(req.nextUrl.searchParams, ["name", "startDate"] as const, "name");
  const includeArchived = req.nextUrl.searchParams.get("includeArchived") === "true";

  const { items, total } = await listVisibleFunds(db, session, {
    includeArchived,
    skip: pagination.skip,
    take: pagination.take,
    orderBy: sort,
  });

  return jsonResponse(paginatedResponse(items, total, pagination));
});

export const POST = withApiHandler(async (req) => {
  const session = await requireAdmin();
  const input = CreateFundSchema.parse(await req.json());
  const fund = await createFund(db, session, input);
  return jsonResponse(fund, { status: 201 });
});
