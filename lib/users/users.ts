import { Prisma } from "@prisma/client";
import type { PrismaClient, User } from "@prisma/client";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { hashPassword } from "@/lib/auth/password";
import { ForbiddenError, NotFoundError, ConflictError } from "@/lib/http/errors";
import { recordAudit } from "@/lib/db/audit";
import type { CreateUserInput, UpdateUserInput } from "@/lib/schemas/user";

function requireAdmin(session: AccessTokenPayload) {
  if (session.role !== "Admin") throw new ForbiddenError();
}

/** Never put a password hash into an AuditLog row, even hashed. */
function scrubPassword(user: User): Omit<User, "passwordHash"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- discarding the hash is the point
  const { passwordHash: _removed, ...rest } = user;
  return rest;
}

export async function listUsers(
  db: PrismaClient,
  session: AccessTokenPayload,
  options: { skip?: number; take?: number } = {},
) {
  requireAdmin(session);
  const [users, total] = await Promise.all([
    db.user.findMany({ orderBy: { email: "asc" }, skip: options.skip, take: options.take }),
    db.user.count(),
  ]);
  return { items: users.map(scrubPassword), total };
}

export async function createUser(db: PrismaClient, session: AccessTokenPayload, input: CreateUserInput) {
  requireAdmin(session);
  const passwordHash = await hashPassword(input.temporaryPassword);

  try {
    return await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { email: input.email, passwordHash, role: input.role, mustChangePassword: true, createdBy: session.sub },
      });
      await recordAudit(tx, { model: "User", kind: "create", entityId: created.id, before: null, after: scrubPassword(created) });
      return scrubPassword(created);
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ConflictError("A user with this email already exists.");
    }
    throw err;
  }
}

async function activeAdminCount(db: PrismaClient, excludingUserId?: string): Promise<number> {
  return db.user.count({ where: { role: "Admin", isActive: true, id: excludingUserId ? { not: excludingUserId } : undefined } });
}

/**
 * docs/PRD.md section 5: "the last active admin cannot demote or
 * deactivate themselves." Read as "the system can never reach zero
 * active admins" (the stated purpose, "stops a fund from being
 * accidentally locked with no admin," wouldn't hold if only
 * self-service changes were guarded), so this blocks the change
 * regardless of who is making it.
 */
export async function updateUser(db: PrismaClient, session: AccessTokenPayload, userId: string, input: UpdateUserInput) {
  requireAdmin(session);
  const existing = await db.user.findUnique({ where: { id: userId } });
  if (!existing) throw new NotFoundError("User not found.");

  const wasAdminActive = existing.role === "Admin" && existing.isActive;
  const staysAdminActive = (input.role ?? existing.role) === "Admin" && (input.isActive ?? existing.isActive);

  if (wasAdminActive && !staysAdminActive) {
    const remaining = await activeAdminCount(db, userId);
    if (remaining === 0) {
      throw new ConflictError("This is the last active admin; promote or activate another admin first.");
    }
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: userId },
      data: { role: input.role, isActive: input.isActive, updatedBy: session.sub },
    });
    await recordAudit(tx, {
      model: "User",
      kind: "update",
      entityId: userId,
      before: scrubPassword(existing),
      after: scrubPassword(updated),
    });
    return scrubPassword(updated);
  });
}
