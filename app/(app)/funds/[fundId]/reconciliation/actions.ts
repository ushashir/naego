"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { runServerAction } from "@/lib/http/with-server-action";
import { createReconciliation } from "@/lib/funds/reconciliations";
import { CreateReconciliationSchema, type CreateReconciliationFormInput } from "@/lib/schemas/reconciliation";

function firstIssueMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export async function createReconciliationAction(fundId: string, input: CreateReconciliationFormInput) {
  const parsed = CreateReconciliationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return createReconciliation(db, session, fundId, parsed.data);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/reconciliation`);
  return result;
}
