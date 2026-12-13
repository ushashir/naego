"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatKobo, parseMoneyShortcut, koboToJson } from "@/lib/money";
import { createObligationAction, settleObligationAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ObligationDTO = {
  id: string;
  debtorContributorId: string;
  creditorContributorId: string | null;
  amount: string;
  settledAmount: string;
  remainingAmount: string;
  reason: string;
  incurredOn: string;
  dueDate: string | null;
  status: "Open" | "PartiallySettled" | "Settled";
};
type Contributor = { id: string; displayName: string };
type TransactionOption = { id: string; valueDate: string; type: string; amount: string };

export function ObligationsPanel({
  fundId,
  currency,
  obligations,
  contributors,
  transactions,
  isAdmin,
}: {
  fundId: string;
  currency: string;
  obligations: ObligationDTO[];
  contributors: Contributor[];
  transactions: TransactionOption[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [debtorContributorId, setDebtorContributorId] = useState(contributors[0]?.id ?? "");
  const [creditorContributorId, setCreditorContributorId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [incurredOn, setIncurredOn] = useState("");
  const [settling, setSettling] = useState<string | null>(null);

  function contributorName(id: string | null): string {
    if (!id) return "The fund";
    return contributors.find((c) => c.id === id)?.displayName ?? "—";
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsedAmount = parseMoneyShortcut(amount);
    if (parsedAmount === null) {
      setError(`Could not parse amount "${amount}".`);
      return;
    }
    setCreating(true);
    const result = await createObligationAction(fundId, {
      debtorContributorId,
      creditorContributorId: creditorContributorId || undefined,
      amount: koboToJson(parsedAmount),
      reason,
      incurredOn,
    });
    setCreating(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAmount("");
    setReason("");
    setIncurredOn("");
    router.refresh();
  }

  async function onSettle(obligationId: string, transactionId: string, remainingAmount: string) {
    setError(null);
    setSettling(obligationId);
    const result = await settleObligationAction(fundId, obligationId, { transactionId, amount: remainingAmount });
    setSettling(null);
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

      {obligations.length === 0 ? (
        <p className="text-sm text-muted-foreground">No obligations yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-2">Debtor</th>
                <th className="p-2">Creditor</th>
                <th className="p-2 text-right">Amount</th>
                <th className="p-2 text-right">Remaining</th>
                <th className="p-2">Reason</th>
                <th className="p-2">Status</th>
                {isAdmin && <th className="p-2" />}
              </tr>
            </thead>
            <tbody>
              {obligations.map((o) => (
                <ObligationRow
                  key={o.id}
                  obligation={o}
                  currency={currency}
                  contributorName={contributorName}
                  transactions={transactions}
                  isAdmin={isAdmin}
                  settling={settling === o.id}
                  onSettle={onSettle}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <form onSubmit={onCreate} className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="obl-debtor">Debtor</Label>
            <select
              id="obl-debtor"
              value={debtorContributorId}
              onChange={(e) => setDebtorContributorId(e.target.value)}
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
            <Label htmlFor="obl-creditor">Creditor (blank = the fund)</Label>
            <select
              id="obl-creditor"
              value={creditorContributorId}
              onChange={(e) => setCreditorContributorId(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">The fund</option>
              {contributors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="obl-amount">Amount</Label>
            <Input id="obl-amount" required placeholder="e.g. 140k" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="obl-reason">Reason</Label>
            <Input id="obl-reason" required value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="obl-date">Incurred on</Label>
            <Input id="obl-date" type="date" required value={incurredOn} onChange={(e) => setIncurredOn(e.target.value)} />
          </div>
          <Button type="submit" disabled={creating}>
            {creating ? "Creating…" : "Add obligation"}
          </Button>
        </form>
      )}
    </div>
  );
}

function ObligationRow({
  obligation: o,
  currency,
  contributorName,
  transactions,
  isAdmin,
  settling,
  onSettle,
}: {
  obligation: ObligationDTO;
  currency: string;
  contributorName: (id: string | null) => string;
  transactions: TransactionOption[];
  isAdmin: boolean;
  settling: boolean;
  onSettle: (obligationId: string, transactionId: string, remainingAmount: string) => void;
}) {
  const [transactionId, setTransactionId] = useState(transactions[0]?.id ?? "");

  return (
    <tr className="border-t align-top">
      <td className="p-2">{contributorName(o.debtorContributorId)}</td>
      <td className="p-2">{contributorName(o.creditorContributorId)}</td>
      <td className="p-2 text-right">{formatKobo(BigInt(o.amount), currency)}</td>
      <td className="p-2 text-right">{formatKobo(BigInt(o.remainingAmount), currency)}</td>
      <td className="p-2">
        {o.reason}
        <div className="text-xs text-muted-foreground">{o.incurredOn}</div>
      </td>
      <td className="p-2">{o.status}</td>
      {isAdmin && (
        <td className="p-2">
          {o.status !== "Settled" && transactions.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              >
                {transactions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.valueDate} · {t.type} · {formatKobo(BigInt(t.amount), currency)}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={settling}
                onClick={() => onSettle(o.id, transactionId, o.remainingAmount)}
              >
                Settle remaining
              </Button>
            </div>
          )}
        </td>
      )}
    </tr>
  );
}
