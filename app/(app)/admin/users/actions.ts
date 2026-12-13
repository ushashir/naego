"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runServerAction } from "@/lib/http/with-server-action";
import { requireUser } from "@/lib/auth/session";
import { createUser, updateUser } from "@/lib/users/users";
import { CreateUserSchema, UpdateUserSchema, type CreateUserInput, type UpdateUserInput } from "@/lib/schemas/user";

function firstIssueMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export async function createUserAction(input: CreateUserInput) {
  const parsed = CreateUserSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return createUser(db, session, parsed.data);
  });
  if (result.ok) revalidatePath("/admin/users");
  return result;
}

export async function updateUserAction(userId: string, input: UpdateUserInput) {
  const parsed = UpdateUserSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssueMessage(parsed.error) } as const;

  const result = await runServerAction(async () => {
    const session = await requireUser();
    return updateUser(db, session, userId, parsed.data);
  });
  if (result.ok) revalidatePath("/admin/users");
  return result;
}
