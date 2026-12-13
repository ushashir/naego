"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatKobo, parseMoneyShortcut, koboToJson } from "@/lib/money";
import { createReconciliationAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ReconciliationDTO = {
  id: string;
  asOfDate: string;
  statementBalance: string;
  computedBalance: string;
  difference: string;
  note: string | null;
};

export function ReconciliationPanel({
  fundId,
  currency,
  reconciliations,
  isAdmin,
}: {
  fundId: string;
  currency: string;
  reconciliations: ReconciliationDTO[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [asOfDate, setAsOfDate] = useState("");
  const [statementBalance, setStatementBalance] = useState("");
  const [note, setNote] = useState("");

  const money = (kobo: string) => formatKobo(BigInt(kobo), currency);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = parseMoneyShortcut(statementBalance);
    if (parsed === null) {
      setError(`Could not parse statement balance "${statementBalance}".`);
      return;
    }
    setCreating(true);
    const result = await createReconciliationAction(fundId, {
      asOfDate,
      statementBalance: koboToJson(parsed),
      note: note || undefined,
    });
    setCreating(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAsOfDate("");
    setStatementBalance("");
    setNote("");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {reconciliations.length === 0 ? (
        <p className="text-sm text-muted-foreground">No reconciliations yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-2">As of</th>
                <th className="p-2 text-right">Statement</th>
                <th className="p-2 text-right">Computed (core pot)</th>
                <th className="p-2 text-right">Difference</th>
                <th className="p-2">Note</th>
              </tr>
            </thead>
            <tbody>
              {reconciliations.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="p-2">{r.asOfDate}</td>
                  <td className="p-2 text-right">{money(r.statementBalance)}</td>
                  <td className="p-2 text-right">{money(r.computedBalance)}</td>
                  <td className="p-2 text-right">{money(r.difference)}</td>
                  <td className="p-2 text-muted-foreground">{r.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <form onSubmit={onCreate} className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="recon-date">As of</Label>
            <Input id="recon-date" type="date" required value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="recon-balance">Statement balance</Label>
            <Input
              id="recon-balance"
              required
              placeholder="e.g. 3680k"
              value={statementBalance}
              onChange={(e) => setStatementBalance(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="recon-note">Note (optional)</Label>
            <Input id="recon-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button type="submit" disabled={creating}>
            {creating ? "Saving…" : "Save snapshot"}
          </Button>
        </form>
      )}
    </div>
  );
}
