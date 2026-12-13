"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { runServerAction, type ActionResult } from "@/lib/http/with-server-action";
import { toJsonSafe } from "@/lib/db/json-safe";
import { createFund, updateFund, archiveFund } from "@/lib/funds/funds";
import { createContributor, updateContributor, deleteContributor } from "@/lib/funds/contributors";
import { grantFundMember, revokeFundMember } from "@/lib/funds/members";
import { CreateFundSchema, UpdateFundSchema, type CreateFundInput, type UpdateFundInput } from "@/lib/schemas/fund";
import {
  CreateContributorSchema,
  UpdateContributorSchema,
  type CreateContributorFormInput,
  type UpdateContributorFormInput,
} from "@/lib/schemas/contributor";

function firstIssueMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export async function createFundAction(input: CreateFundInput): Promise<ActionResult<{ id: string }>> {
  const parsed = CreateFundSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) };

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return createFund(db, session, parsed.data);
  });
  if (!result.ok) return result;
  revalidatePath("/");
  return { ok: true, data: { id: result.data.id } };
}

export async function updateFundAction(fundId: string, version: number, input: UpdateFundInput) {
  const parsed = UpdateFundSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return updateFund(db, session, fundId, parsed.data, version);
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath(`/funds/${fundId}`);
    revalidatePath(`/funds/${fundId}/settings`);
  }
  return result;
}

export async function archiveFundAction(fundId: string, version: number) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return archiveFund(db, session, fundId, version);
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath(`/funds/${fundId}`);
    revalidatePath(`/funds/${fundId}/settings`);
  }
  return result;
}

export async function createContributorAction(fundId: string, input: CreateContributorFormInput) {
  const parsed = CreateContributorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return createContributor(db, session, fundId, parsed.data);
  });
  if (!result.ok) return result;
  revalidatePath(`/funds/${fundId}/settings`);
  return { ok: true, data: toJsonSafe(result.data) } as const;
}

export async function updateContributorAction(fundId: string, contributorId: string, input: UpdateContributorFormInput) {
  const parsed = UpdateContributorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return updateContributor(db, session, fundId, contributorId, parsed.data);
  });
  if (!result.ok) return result;
  revalidatePath(`/funds/${fundId}/settings`);
  return { ok: true, data: toJsonSafe(result.data) } as const;
}

export async function deleteContributorAction(fundId: string, contributorId: string, reason: string) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return deleteContributor(db, session, fundId, contributorId, reason);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/settings`);
  return result.ok ? ({ ok: true, data: toJsonSafe(result.data) } as const) : result;
}

export async function grantFundMemberAction(fundId: string, userId: string) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return grantFundMember(db, session, fundId, userId);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/settings`);
  return result;
}

export async function revokeFundMemberAction(fundId: string, userId: string) {
  const result = await runServerAction(async () => {
    const session = await requireUser();
    return revokeFundMember(db, session, fundId, userId);
  });
  if (result.ok) revalidatePath(`/funds/${fundId}/settings`);
  return result;
}
