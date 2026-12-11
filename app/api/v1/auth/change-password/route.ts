import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { AppError } from "@/lib/http/errors";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/db/audit";
import { ChangePasswordSchema } from "@/lib/schemas/auth";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { signAccessToken } from "@/lib/auth/tokens";
import { requireUser, setAccessCookie } from "@/lib/auth/session";

/** AUTH-4 (forced on first sign-in) and AUTH-6 (any time) both land here. */
export const POST = withApiHandler(async (req) => {
  const session = await requireUser();
  const { currentPassword, newPassword } = ChangePasswordSchema.parse(await req.json());

  const user = await prisma.user.findUnique({ where: { id: session.sub } });
  if (!user) throw new AppError(401, "https://naego.app/problems/unauthorized", "Sign-in required.");

  const currentOk = await verifyPassword(currentPassword, user.passwordHash);
  if (!currentOk) {
    throw new AppError(
      400,
      "https://naego.app/problems/validation-error",
      "Current password is incorrect.",
    );
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    await recordAudit(tx, {
      model: "User",
      kind: "update",
      entityId: user.id,
      before: { ...user, passwordHash: "[redacted]" },
      after: { ...user, passwordHash: "[redacted]", mustChangePassword: false },
    });
  });

  const accessToken = await signAccessToken({ sub: user.id, role: user.role, mustChangePassword: false });
  await setAccessCookie(accessToken);

  return NextResponse.json({ ok: true });
});
