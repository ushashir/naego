"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { runServerAction } from "@/lib/http/with-server-action";
import { createObligation, settleObligation } from "@/lib/funds/obligations";
import {
  CreateObligationSchema,
  SettleObligationSchema,
  type CreateObligationFormInput,
  type SettleObligationFormInput,
} from "@/lib/schemas/obligation";

function firstIssueMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export async function createObligationAction(fundId: string, input: CreateObligationFormInput) {
  const parsed = CreateObligationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return createObligation(db, session, fundId, parsed.data);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/obligations`);
  return result;
}

export async function settleObligationAction(fundId: string, obligationId: string, input: SettleObligationFormInput) {
  const parsed = SettleObligationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return settleObligation(db, session, fundId, obligationId, parsed.data);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/obligations`);
  return result;
}
