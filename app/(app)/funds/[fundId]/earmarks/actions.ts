"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { runServerAction } from "@/lib/http/with-server-action";
import { createEarmark, updateEarmark, closeEarmark } from "@/lib/funds/earmarks";
import { CreateEarmarkSchema, UpdateEarmarkSchema, type CreateEarmarkFormInput, type UpdateEarmarkFormInput } from "@/lib/schemas/earmark";

function firstIssueMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export async function createEarmarkAction(fundId: string, input: CreateEarmarkFormInput) {
  const parsed = CreateEarmarkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return createEarmark(db, session, fundId, parsed.data);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/earmarks`);
  return result;
}

export async function updateEarmarkAction(fundId: string, earmarkId: string, input: UpdateEarmarkFormInput) {
  const parsed = UpdateEarmarkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return updateEarmark(db, session, fundId, earmarkId, parsed.data);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/earmarks`);
  return result;
}

export async function closeEarmarkAction(fundId: string, earmarkId: string) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return closeEarmark(db, session, fundId, earmarkId);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/earmarks`);
  return result;
}
