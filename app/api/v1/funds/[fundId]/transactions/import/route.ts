import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/json-response";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { previewImport, commitImport } from "@/lib/funds/import";

type Params = { fundId: string };

/** `?dryRun=true` (the default) previews without writing; `?dryRun=false` commits. Body is the raw CSV text. */
export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const csvText = await req.text();
  const dryRun = req.nextUrl.searchParams.get("dryRun") !== "false";

  const result = dryRun ? await previewImport(db, session, params.fundId, csvText) : await commitImport(db, session, params.fundId, csvText);
  return jsonResponse(result);
});
