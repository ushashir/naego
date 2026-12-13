import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getFund } from "@/lib/funds/funds";
import { requireUser } from "@/lib/auth/session";
import { getAnalytics } from "@/lib/analytics/query";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
import { formatKobo } from "@/lib/money";
import { Button } from "@/components/ui/button";

export default async function FundOverviewPage({ params }: { params: Promise<{ fundId: string }> }) {
  const { fundId } = await params;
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

  const analytics = await getAnalytics(db, session, fundId, {});
  const money = (kobo: string) => formatKobo(BigInt(kobo), fund.currency);

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-8 p-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{fund.name}</h1>
          <p className="text-sm text-muted-foreground">
            {fund.institution ?? "No institution set"} · {fund.style} · {fund.currency}
            {fund.status === "Archived" && " · Archived"}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild size="sm">
            <Link href={`/funds/${fund.id}/ledger`}>Ledger</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/funds/${fund.id}/earmarks`}>Earmarks</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/funds/${fund.id}/obligations`}>Obligations</Link>
          </Button>
          {session.role === "Admin" && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/funds/${fund.id}/reconciliation`}>Reconciliation</Link>
            </Button>
          )}
          {session.role === "Admin" && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/funds/${fund.id}/settings`}>Settings</Link>
            </Button>
          )}
        </div>
      </div>

      {fund.description && <p>{fund.description}</p>}

      {/* KPI row */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Account balance" value={money(analytics.kpis.accountBalance)} />
        <Kpi label="Core pot" value={money(analytics.kpis.corePot)} />
        <Kpi label="Total contributed" value={money(analytics.kpis.totalContributed)} />
        <Kpi
          label="Interest earned"
          value={money(analytics.kpis.interestEarned)}
          hint={analytics.kpis.effectiveYield !== null ? `${(analytics.kpis.effectiveYield * 100).toFixed(2)}% yield` : undefined}
        />
        <Kpi label="Parked in earmarks" value={money(analytics.kpis.parkedInEarmarks)} hint={`${analytics.kpis.earmarkCount} open`} />
        <Kpi label="Owed to fund" value={money(analytics.kpis.openObligationsToFund)} />
        <Kpi label="Between contributors" value={money(analytics.kpis.openObligationsBetweenContributors)} />
      </section>

      {/* Insights strip */}
      {analytics.insights.length > 0 && (
        <section className="flex flex-col gap-1 rounded-md border bg-secondary/40 p-4 text-sm">
          {analytics.insights.map((insight, i) => (
            <p key={i}>{insight}</p>
          ))}
        </section>
      )}

      {/* Contributor table */}
      <section>
        <h2 className="mb-3 text-lg font-medium">Contributors</h2>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-2">Contributor</th>
                <th className="p-2 text-right">Total</th>
                <th className="p-2 text-right">Share</th>
                <th className="p-2 text-right">Count</th>
                <th className="p-2 text-right">Average</th>
                <th className="p-2 text-right">Largest</th>
                <th className="p-2 text-right">Smallest</th>
                <th className="p-2">Last payment</th>
                <th className="p-2 text-right">Months missed</th>
                <th className="p-2 text-right">Owes</th>
                <th className="p-2 text-right">Owed</th>
              </tr>
            </thead>
            <tbody>
              {analytics.contributors.map((c) => (
                <tr key={c.contributorId} className="border-t">
                  <td className="p-2">
                    <Link
                      href={`/funds/${fundId}/ledger?contributorId=${c.contributorId}`}
                      className="flex items-center gap-2 hover:underline"
                    >
                      <span className="h-3 w-3 rounded-full border" style={{ backgroundColor: c.color }} aria-hidden />
                      {c.displayName}
                    </Link>
                  </td>
                  <td className="p-2 text-right">{money(c.total)}</td>
                  <td className="p-2 text-right">{(c.sharePercent * 100).toFixed(1)}%</td>
                  <td className="p-2 text-right">{c.count}</td>
                  <td className="p-2 text-right">{money(c.average)}</td>
                  <td className="p-2 text-right">{c.largest ? `${money(c.largest.amount)} (${c.largest.date})` : "—"}</td>
                  <td className="p-2 text-right">{c.smallest ? `${money(c.smallest.amount)} (${c.smallest.date})` : "—"}</td>
                  <td className="p-2">{c.lastPaymentDate ?? "—"}</td>
                  <td className="p-2 text-right">{c.monthsWithNoPayment}</td>
                  <td className="p-2 text-right">{money(c.owes)}</td>
                  <td className="p-2 text-right">{money(c.owed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* CH-6: earmark progress, as a table (no earmark/obligation management UI until PR 8) */}
      {analytics.earmarks.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-medium">Earmarks</h2>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-left">
                <tr>
                  <th className="p-2">Name</th>
                  <th className="p-2 text-right">Balance</th>
                  <th className="p-2 text-right">Target</th>
                  <th className="p-2 text-right">Progress</th>
                  <th className="p-2">Due</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {analytics.earmarks.map((e) => (
                  <tr key={e.id} className="border-t">
                    <td className="p-2">{e.name}</td>
                    <td className="p-2 text-right">{money(e.balance)}</td>
                    <td className="p-2 text-right">{e.target ? money(e.target) : "—"}</td>
                    <td className="p-2 text-right">{e.progress !== null ? `${(e.progress * 100).toFixed(0)}%` : "—"}</td>
                    <td className="p-2">{e.dueDate ?? "—"}</td>
                    <td className="p-2">{e.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* CH-7: spending by category (SharedWallet funds) */}
      {analytics.byCategory.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-medium">Spending by category</h2>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-left">
                <tr>
                  <th className="p-2">Category</th>
                  <th className="p-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {analytics.byCategory.map((row) => (
                  <tr key={row.category} className="border-t">
                    <td className="p-2">{row.category}</td>
                    <td className="p-2 text-right">{money(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Charts (CH-1 through CH-5) are shown here as data tables rather than Apache ECharts visuals; see{" "}
        <code>docs/PLAN.md</code> (PR 6) for why. Every number above comes from this same analytics response, so it can
        never disagree with the ledger.
      </p>
    </main>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
