"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createUserAction, updateUserAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type UserRow = {
  id: string;
  email: string;
  role: "Admin" | "Viewer";
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
};

export function UsersPanel({ users, currentUserId }: { users: UserRow[]; currentUserId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [role, setRole] = useState<"Admin" | "Viewer">("Viewer");

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    const result = await createUserAction({ email, temporaryPassword, role });
    setCreating(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEmail("");
    setTemporaryPassword("");
    setRole("Viewer");
    router.refresh();
  }

  async function onToggleRole(user: UserRow) {
    const result = await updateUserAction(user.id, { role: user.role === "Admin" ? "Viewer" : "Admin" });
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  async function onToggleActive(user: UserRow) {
    const result = await updateUserAction(user.id, { isActive: !user.isActive });
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-secondary text-left">
            <tr>
              <th className="p-2">Email</th>
              <th className="p-2">Role</th>
              <th className="p-2">Status</th>
              <th className="p-2">Last sign-in</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t">
                <td className="p-2">
                  {u.email}
                  {u.id === currentUserId && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                  {u.mustChangePassword && <span className="ml-2 text-xs text-muted-foreground">(must change password)</span>}
                </td>
                <td className="p-2">{u.role}</td>
                <td className="p-2">{u.isActive ? "Active" : "Deactivated"}</td>
                <td className="p-2">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("en-NG") : "Never"}</td>
                <td className="p-2 text-right">
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => onToggleRole(u)}>
                      {u.role === "Admin" ? "Demote to viewer" : "Promote to admin"}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => onToggleActive(u)}>
                      {u.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={onCreate} className="flex flex-wrap items-end gap-3 border-t pt-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-email">Email</Label>
          <Input id="new-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-password">Temporary password</Label>
          <Input
            id="new-password"
            type="text"
            required
            minLength={8}
            value={temporaryPassword}
            onChange={(e) => setTemporaryPassword(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-role">Role</Label>
          <select
            id="new-role"
            value={role}
            onChange={(e) => setRole(e.target.value as "Admin" | "Viewer")}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="Viewer">Viewer</option>
            <option value="Admin">Admin</option>
          </select>
        </div>
        <Button type="submit" disabled={creating}>
          {creating ? "Creating…" : "Create user"}
        </Button>
      </form>
    </div>
  );
}
