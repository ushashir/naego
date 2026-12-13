"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatKobo, parseMoneyShortcut, koboToJson } from "@/lib/money";
import { createTransactionAction, deleteTransactionAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type TransactionDTO = {
  id: string;
  type: string;
  amount: string;
  direction: string | null;
  valueDate: string;
  contributorId: string | null;
  category: string | null;
  note: string | null;
  version: number;
  runningBalance: string;
};

type Contributor = { id: string; displayName: string };

/** Quick-add only offers the core-ledger types; EarmarkDeposit/Release need an earmark picker that doesn't exist until PR 8 adds Earmark CRUD. */
const QUICK_ADD_TYPES = ["Contribution", "Withdrawal", "Interest", "Adjustment", "OpeningBalance"] as const;

export function LedgerTable({
  fundId,
  transactions,
  contributors,
  categories,
  currency,
  isAdmin,
}: {
  fundId: string;
  transactions: TransactionDTO[];
  contributors: Contributor[];
  categories: string[];
  currency: string;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<(typeof QUICK_ADD_TYPES)[number]>("Contribution");
  const [amount, setAmount] = useState("");
  const [valueDate, setValueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [contributorId, setContributorId] = useState("");
  const [category, setCategory] = useState("");
  const [direction, setDirection] = useState<"Credit" | "Debit">("Credit");
  const [note, setNote] = useState("");

  function contributorName(id: string | null): string {
    if (!id) return "—";
    return contributors.find((c) => c.id === id)?.displayName ?? "—";
  }

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const kobo = parseMoneyShortcut(amount);
    if (kobo === null || kobo <= 0n) {
      setError('Amount must be a positive number, e.g. "15000" or "100k".');
      return;
    }

    setAdding(true);
    const result = await createTransactionAction(fundId, {
      type,
      amount: koboToJson(kobo),
      valueDate,
      contributorId: type === "Contribution" ? contributorId || undefined : contributorId || undefined,
      category: type === "Withdrawal" ? category || undefined : undefined,
      direction: type === "Adjustment" ? direction : undefined,
      note: note || undefined,
    });
    setAdding(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAmount("");
    setNote("");
    router.refresh();
  }

  async function onDelete(t: TransactionDTO) {
    const reason = prompt("Why remove this transaction?");
    if (!reason) return;
    const result = await deleteTransactionAction(fundId, t.id, reason);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {transactions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No transactions match these filters.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-2">Date</th>
                <th className="p-2">Type</th>
                <th className="p-2">Contributor</th>
                <th className="p-2">Category</th>
                <th className="p-2">Note</th>
                <th className="p-2 text-right">Amount</th>
                <th className="p-2 text-right">Balance</th>
                <th className="p-2" />
                {isAdmin && <th className="p-2" />}
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="p-2">{t.valueDate}</td>
                  <td className="p-2">{t.type}</td>
                  <td className="p-2">{contributorName(t.contributorId)}</td>
                  <td className="p-2">{t.category ?? "—"}</td>
                  <td className="p-2 text-muted-foreground">{t.note ?? ""}</td>
                  <td className="p-2 text-right">{formatKobo(BigInt(t.amount), currency)}</td>
                  <td className="p-2 text-right">{formatKobo(BigInt(t.runningBalance), currency)}</td>
                  <td className="p-2 text-right">
                    <Link href={`/funds/${fundId}/ledger/${t.id}/history`} className="text-sm text-muted-foreground hover:underline">
                      History
                    </Link>
                  </td>
                  {isAdmin && (
                    <td className="p-2 text-right">
                      <Button type="button" variant="destructive" size="sm" onClick={() => onDelete(t)}>
                        Delete
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <form onSubmit={onAdd} className="flex flex-wrap items-end gap-2 border-t pt-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="txn-type">Type</Label>
            <select
              id="txn-type"
              value={type}
              onChange={(e) => setType(e.target.value as (typeof QUICK_ADD_TYPES)[number])}
              className="h-10 rounded-md border border-input bg-background px-2"
            >
              {QUICK_ADD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="txn-amount">Amount</Label>
            <Input
              id="txn-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="100k"
              className="w-28"
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="txn-date">Date</Label>
            <Input id="txn-date" type="date" value={valueDate} onChange={(e) => setValueDate(e.target.value)} required />
          </div>
          {type === "Contribution" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="txn-contributor">Contributor</Label>
              <select
                id="txn-contributor"
                value={contributorId}
                onChange={(e) => setContributorId(e.target.value)}
                className="h-10 rounded-md border border-input bg-background px-2"
                required
              >
                <option value="">Select...</option>
                {contributors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}
          {type === "Withdrawal" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="txn-category">Category</Label>
              <select
                id="txn-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 rounded-md border border-input bg-background px-2"
                required
              >
                <option value="">Select...</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
          {type === "Adjustment" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="txn-direction">Direction</Label>
              <select
                id="txn-direction"
                value={direction}
                onChange={(e) => setDirection(e.target.value as "Credit" | "Debit")}
                className="h-10 rounded-md border border-input bg-background px-2"
              >
                <option value="Credit">Credit</option>
                <option value="Debit">Debit</option>
              </select>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="txn-note">Note (optional)</Label>
            <Input id="txn-note" value={note} onChange={(e) => setNote(e.target.value)} className="w-40" />
          </div>
          <Button type="submit" size="sm" disabled={adding}>
            {adding ? "Adding..." : "Add transaction"}
          </Button>
        </form>
      )}
    </div>
  );
}
