import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { listUsers } from "@/lib/users/users";
import { UsersPanel, type UserRow } from "./users-panel";

export default async function AdminUsersPage() {
  const session = await requireUser();

  if (session.role !== "Admin") {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <p className="text-muted-foreground">Only an admin can manage users.</p>
      </main>
    );
  }

  const { items } = await listUsers(db, session, { take: 200 });
  const users: UserRow[] = items.map((u) => ({
    id: u.id,
    email: u.email,
    role: u.role,
    isActive: u.isActive,
    mustChangePassword: u.mustChangePassword,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
  }));

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-8">
      <h1 className="text-2xl font-semibold">Users</h1>
      <UsersPanel users={users} currentUserId={session.sub} />
    </main>
  );
}
