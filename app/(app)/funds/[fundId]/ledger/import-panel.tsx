"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type RowResult = {
  rowNumber: number;
  ok: boolean;
  duplicate: boolean;
  errors: string[];
  record: Record<string, string>;
};
type PreviewResult = { rows: RowResult[]; validCount: number; errorCount: number; duplicateCount: number };

export function ImportPanel({ fundId }: { fundId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [committed, setCommitted] = useState<number | null>(null);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCommitted(null);
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/v1/funds/${fundId}/transactions/import?dryRun=true`, {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: text,
    });
    setBusy(false);
    if (!res.ok) {
      setError("Could not preview this file.");
      return;
    }
    setPreview(await res.json());
  }

  async function onCommit() {
    if (!csvText) return;
    setBusy(true);
    const res = await fetch(`/api/v1/funds/${fundId}/transactions/import?dryRun=false`, {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: csvText,
    });
    setBusy(false);
    if (!res.ok) {
      setError("Import failed.");
      return;
    }
    const result = await res.json();
    setCommitted(result.inserted);
    setPreview(null);
    setCsvText(null);
    router.refresh();
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Import CSV
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Import transactions from CSV</h3>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Columns: <code>type, valueDate, amount, contributorName, category, note, reference, direction</code>. Amount accepts
        &quot;100k&quot; or a plain number, same as the quick-add form.
      </p>
      <input type="file" accept=".csv,text/csv" onChange={onFile} disabled={busy} />

      {error && <p className="text-sm text-destructive">{error}</p>}
      {committed !== null && <p className="text-sm text-muted-foreground">Imported {committed} row(s).</p>}

      {preview && (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            {preview.validCount} ready to import, {preview.duplicateCount} duplicate(s) skipped, {preview.errorCount} error(s).
          </p>
          <div className="max-h-64 overflow-auto rounded border">
            <table className="w-full text-xs">
              <thead className="bg-secondary text-left">
                <tr>
                  <th className="p-1">Row</th>
                  <th className="p-1">Type</th>
                  <th className="p-1">Date</th>
                  <th className="p-1">Amount</th>
                  <th className="p-1">Contributor</th>
                  <th className="p-1">Status</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.rowNumber} className="border-t">
                    <td className="p-1">{r.rowNumber}</td>
                    <td className="p-1">{r.record.type}</td>
                    <td className="p-1">{r.record.valueDate}</td>
                    <td className="p-1">{r.record.amount}</td>
                    <td className="p-1">{r.record.contributorName}</td>
                    <td className="p-1">
                      {r.duplicate ? "Duplicate" : r.ok ? "OK" : r.errors.join("; ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button type="button" size="sm" disabled={busy || preview.validCount === 0} onClick={onCommit}>
            {busy ? "Importing…" : `Import ${preview.validCount} row(s)`}
          </Button>
        </div>
      )}
    </div>
  );
}
