"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { runServerAction } from "@/lib/http/with-server-action";
import { toJsonSafe } from "@/lib/db/json-safe";
import { createTransaction, updateTransaction, deleteTransaction, restoreTransaction } from "@/lib/funds/transactions";
import {
  CreateTransactionSchema,
  UpdateTransactionSchema,
  type CreateTransactionFormInput,
  type UpdateTransactionFormInput,
} from "@/lib/schemas/transaction";

function firstIssueMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export async function createTransactionAction(fundId: string, input: CreateTransactionFormInput) {
  const parsed = CreateTransactionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    // No Idempotency-Key here: that's specifically for the REST API
    // (docs/API.md section 1); this form's own double-submit risk is
    // handled by disabling the submit button while pending, not by
    // full idempotency-key infrastructure.
    return createTransaction(db, session, fundId, parsed.data, null);
  });
  if (!result.ok) return result;
  revalidatePath(`/funds/${fundId}/ledger`);
  return { ok: true, data: toJsonSafe(result.data) } as const;
}

export async function updateTransactionAction(
  fundId: string,
  transactionId: string,
  version: number,
  input: UpdateTransactionFormInput,
) {
  const parsed = UpdateTransactionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return updateTransaction(db, session, fundId, transactionId, parsed.data, version);
  });
  if (!result.ok) return result;
  revalidatePath(`/funds/${fundId}/ledger`);
  return { ok: true, data: toJsonSafe(result.data) } as const;
}

export async function deleteTransactionAction(fundId: string, transactionId: string, reason: string) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return deleteTransaction(db, session, fundId, transactionId, reason);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/ledger`);
  return result.ok ? ({ ok: true, data: toJsonSafe(result.data) } as const) : result;
}

export async function restoreTransactionAction(fundId: string, transactionId: string) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return restoreTransaction(db, session, fundId, transactionId);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/ledger`);
  return result.ok ? ({ ok: true, data: toJsonSafe(result.data) } as const) : result;
}
