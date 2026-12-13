"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { grantFundMemberAction, revokeFundMemberAction } from "../../actions";
import { Button } from "@/components/ui/button";

type Member = { userId: string; user: { email: string } };
type GrantableUser = { id: string; email: string };

export function MembersPanel({
  fundId,
  members,
  grantableUsers,
}: {
  fundId: string;
  members: Member[];
  grantableUsers: GrantableUser[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(grantableUsers[0]?.id ?? "");
  const [granting, setGranting] = useState(false);

  async function onGrant(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    setGranting(true);
    const result = await grantFundMemberAction(fundId, selected);
    setGranting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function onRevoke(userId: string) {
    const result = await revokeFundMemberAction(fundId, userId);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">No viewers have been given access to this fund.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between rounded-md border p-3">
              <span>{m.user.email}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => onRevoke(m.userId)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {grantableUsers.length > 0 && (
        <form onSubmit={onGrant} className="flex items-end gap-2 border-t pt-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="grant-user" className="text-sm font-medium">
              Grant access to
            </label>
            <select
              id="grant-user"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="h-10 min-w-48 rounded-md border border-input bg-background px-3 text-sm"
            >
              {grantableUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.email}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm" disabled={granting}>
            {granting ? "Granting..." : "Grant access"}
          </Button>
        </form>
      )}
    </div>
  );
}
