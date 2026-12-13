"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatKobo, parseMoneyShortcut, koboToJson } from "@/lib/money";
import { createEarmarkAction, closeEarmarkAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type EarmarkDTO = {
  id: string;
  name: string;
  status: "Open" | "Closed";
  ownerContributorId: string;
  targetAmount: string | null;
  dueDate: string | null;
  balance: string;
};
type Contributor = { id: string; displayName: string };

export function EarmarksPanel({
  fundId,
  currency,
  earmarks,
  contributors,
  isAdmin,
}: {
  fundId: string;
  currency: string;
  earmarks: EarmarkDTO[];
  contributors: Contributor[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [ownerContributorId, setOwnerContributorId] = useState(contributors[0]?.id ?? "");
  const [targetAmount, setTargetAmount] = useState("");
  const [dueDate, setDueDate] = useState("");

  function contributorName(id: string): string {
    return contributors.find((c) => c.id === id)?.displayName ?? "—";
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!ownerContributorId) {
      setError("This fund has no contributors yet.");
      return;
    }
    const target = targetAmount.trim() ? parseMoneyShortcut(targetAmount) : null;
    if (targetAmount.trim() && target === null) {
      setError(`Could not parse target amount "${targetAmount}".`);
      return;
    }
    setCreating(true);
    const result = await createEarmarkAction(fundId, {
      ownerContributorId,
      name,
      targetAmount: target !== null ? koboToJson(target) : undefined,
      dueDate: dueDate || undefined,
    });
    setCreating(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setName("");
    setTargetAmount("");
    setDueDate("");
    router.refresh();
  }

  async function onClose(earmarkId: string) {
    const result = await closeEarmarkAction(fundId, earmarkId);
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

      {earmarks.length === 0 ? (
        <p className="text-sm text-muted-foreground">No earmarks yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-2">Name</th>
                <th className="p-2">Owner</th>
                <th className="p-2 text-right">Balance</th>
                <th className="p-2 text-right">Target</th>
                <th className="p-2">Due</th>
                <th className="p-2">Status</th>
                {isAdmin && <th className="p-2" />}
              </tr>
            </thead>
            <tbody>
              {earmarks.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="p-2">{e.name}</td>
                  <td className="p-2">{contributorName(e.ownerContributorId)}</td>
                  <td className="p-2 text-right">{formatKobo(BigInt(e.balance), currency)}</td>
                  <td className="p-2 text-right">{e.targetAmount ? formatKobo(BigInt(e.targetAmount), currency) : "—"}</td>
                  <td className="p-2">{e.dueDate ?? "—"}</td>
                  <td className="p-2">{e.status}</td>
                  {isAdmin && (
                    <td className="p-2 text-right">
                      {e.status === "Open" && (
                        <Button type="button" variant="outline" size="sm" onClick={() => onClose(e.id)}>
                          Close
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <form onSubmit={onCreate} className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="earmark-name">Name</Label>
            <Input id="earmark-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="earmark-owner">Owner</Label>
            <select
              id="earmark-owner"
              value={ownerContributorId}
              onChange={(e) => setOwnerContributorId(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              {contributors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="earmark-target">Target (optional)</Label>
            <Input id="earmark-target" placeholder="e.g. 900k" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="earmark-due">Due date (optional)</Label>
            <Input id="earmark-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <Button type="submit" disabled={creating}>
            {creating ? "Creating…" : "Add earmark"}
          </Button>
        </form>
      )}
    </div>
  );
}
