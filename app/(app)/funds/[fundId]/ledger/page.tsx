import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { getFund } from "@/lib/funds/funds";
import { listContributors } from "@/lib/funds/contributors";
import { listTransactions } from "@/lib/funds/transactions";
import { toJsonSafe } from "@/lib/db/json-safe";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
import { parsePagination, parseSort } from "@/lib/http/pagination";
import { TransactionFilterSchema } from "@/lib/schemas/transaction";
import type { FundSettings } from "@/lib/schemas/fund";
import { LedgerTable, type TransactionDTO } from "./ledger-table";
import { ImportPanel } from "./import-panel";

type SearchParams = Record<string, string | string[] | undefined>;

function asParams(sp: SearchParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string") params.set(key, value);
  }
  return params;
}

export default async function LedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ fundId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { fundId } = await params;
  const sp = asParams(await searchParams);
  const session = await requireUser();

  let fund;
  try {
    fund = await getFund(db, session, fundId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    if (err instanceof ForbiddenError) {
      return (
        <main className="mx-auto max-w-2xl p-8">
          <p className="text-muted-foreground">You don&apos;t have access to this fund.</p>
        </main>
      );
    }
    throw err;
  }

  const contributors = await listContributors(db, session, fundId);
  const pagination = parsePagination(sp);
  const sort = parseSort(sp, ["valueDate", "amount"] as const, "valueDate");
  const filter = TransactionFilterSchema.parse({
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    contributorId: sp.get("contributorId") || undefined,
    type: sp.get("type") || undefined,
    earmarkId: sp.get("earmarkId") || undefined,
    minAmount: sp.get("minAmount") || undefined,
    maxAmount: sp.get("maxAmount") || undefined,
  });

  const { items, total } = await listTransactions(db, session, fundId, { ...pagination, filter, sort });
  const settings = fund.settings as FundSettings;

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-8">
      <div>
        <h1 className="text-2xl font-semibold">{fund.name}</h1>
        <p className="text-sm text-muted-foreground">Ledger &middot; {total} transactions</p>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-2 rounded-md border p-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="from" className="text-xs text-muted-foreground">
            From
          </label>
          <input id="from" name="from" type="date" defaultValue={sp.get("from") ?? ""} className="h-9 rounded-md border px-2 text-sm" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="to" className="text-xs text-muted-foreground">
            To
          </label>
          <input id="to" name="to" type="date" defaultValue={sp.get("to") ?? ""} className="h-9 rounded-md border px-2 text-sm" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="contributorId" className="text-xs text-muted-foreground">
            Contributor
          </label>
          <select
            id="contributorId"
            name="contributorId"
            defaultValue={sp.get("contributorId") ?? ""}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          >
            <option value="">All</option>
            {contributors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="h-9 rounded-md border px-3 text-sm">
          Filter
        </button>
        <a href={`/funds/${fundId}/ledger`} className="text-sm text-muted-foreground underline">
          Clear filters
        </a>
        <a href={`/api/v1/funds/${fundId}/transactions/export?${sp.toString()}`} className="ml-auto text-sm text-muted-foreground underline">
          Export CSV
        </a>
      </form>

      {session.role === "Admin" && <ImportPanel fundId={fundId} />}

      <LedgerTable
        fundId={fundId}
        transactions={toJsonSafe(items) as TransactionDTO[]}
        contributors={contributors.map((c) => ({ id: c.id, displayName: c.displayName }))}
        categories={settings.categories}
        currency={fund.currency}
        isAdmin={session.role === "Admin"}
      />
    </main>
  );
}
