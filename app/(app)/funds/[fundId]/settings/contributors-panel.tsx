"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatKobo, parseMoneyInput } from "@/lib/money";
import { createContributorAction, updateContributorAction, deleteContributorAction } from "../../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ContributorDTO = {
  id: string;
  displayName: string;
  color: string;
  monthlyTarget: string | null;
  isActive: boolean;
};
type Contributor = ContributorDTO;

const DEFAULT_COLOR = "#3b82f6";

export function ContributorsPanel({ fundId, contributors }: { fundId: string; contributors: Contributor[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [monthlyTarget, setMonthlyTarget] = useState("");
  const [adding, setAdding] = useState(false);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (monthlyTarget.trim() && parseMoneyInput(monthlyTarget) === null) {
      setError('Monthly target must be a plain number, e.g. "50000" or "50000.00".');
      return;
    }

    setAdding(true);
    const result = await createContributorAction(fundId, {
      displayName,
      color,
      monthlyTarget: monthlyTarget.trim() ? parseMoneyInput(monthlyTarget)!.toString() : undefined,
    });
    setAdding(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDisplayName("");
    setColor(DEFAULT_COLOR);
    setMonthlyTarget("");
    router.refresh();
  }

  async function onToggleActive(contributor: Contributor) {
    const result = await updateContributorAction(fundId, contributor.id, { isActive: !contributor.isActive });
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  async function onDelete(contributor: Contributor) {
    const reason = prompt(`Why remove "${contributor.displayName}"?`);
    if (!reason) return;
    const result = await deleteContributorAction(fundId, contributor.id, reason);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {contributors.length === 0 ? (
        <p className="text-sm text-muted-foreground">No contributors yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {contributors.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-md border p-3">
              <div className="flex items-center gap-2">
                <span className="h-4 w-4 rounded-full border" style={{ backgroundColor: c.color }} aria-hidden />
                <div>
                  <p className={c.isActive ? "font-medium" : "font-medium text-muted-foreground line-through"}>
                    {c.displayName}
                  </p>
                  {c.monthlyTarget && (
                    <p className="text-xs text-muted-foreground">Target: {formatKobo(BigInt(c.monthlyTarget))}/mo</p>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onToggleActive(c)}>
                  {c.isActive ? "Deactivate" : "Reactivate"}
                </Button>
                <Button type="button" variant="destructive" size="sm" onClick={() => onDelete(c)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <form onSubmit={onAdd} className="flex flex-wrap items-end gap-2 border-t pt-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-contributor-name">Name</Label>
          <Input
            id="new-contributor-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            className="w-40"
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-contributor-color">Color</Label>
          <input
            id="new-contributor-color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-10 w-14 rounded-md border border-input"
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="new-contributor-target">Monthly target (optional)</Label>
          <Input
            id="new-contributor-target"
            value={monthlyTarget}
            onChange={(e) => setMonthlyTarget(e.target.value)}
            placeholder="50000"
            className="w-32"
          />
        </div>
        <Button type="submit" size="sm" disabled={adding}>
          {adding ? "Adding..." : "Add contributor"}
        </Button>
      </form>
    </div>
  );
}
