import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { listVisibleFunds } from "@/lib/funds/funds";
import { getFundSummary } from "@/lib/analytics/summary";
import { formatKobo } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/sign-out-button";

export default async function HomePage() {
  const session = await requireUser();
  const { items: funds } = await listVisibleFunds(db, session);
  const summaries = await Promise.all(funds.map((fund) => getFundSummary(db, fund.id)));

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Naego</h1>
        <div className="flex items-center gap-4">
          {session.role === "Admin" && (
            <Link href="/admin/users" className="text-sm text-muted-foreground hover:underline">
              Users
            </Link>
          )}
          <Link href="/admin/activity" className="text-sm text-muted-foreground hover:underline">
            Activity log
          </Link>
          <SignOutButton />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Your funds</h2>
        {session.role === "Admin" && (
          <Button asChild size="sm">
            <Link href="/funds/new">New fund</Link>
          </Button>
        )}
      </div>

      {funds.length === 0 ? (
        <p className="text-muted-foreground">
          {session.role === "Admin"
            ? "No funds yet. Create one to get started."
            : "You haven't been given access to any funds yet. Ask an admin to add you."}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-md border">
          {funds.map((fund, i) => {
            const summary = summaries[i]!;
            return (
              <li key={fund.id}>
                <Link href={`/funds/${fund.id}`} className="flex items-center justify-between gap-4 p-4 hover:bg-secondary">
                  <div>
                    <p className="font-medium">{fund.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {fund.institution ?? "No institution set"} · {fund.style} · {fund.currency}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium">{formatKobo(summary.balance, fund.currency)}</p>
                    <p className="text-sm text-muted-foreground">
                      {summary.lastActivityDate
                        ? `Last activity ${summary.lastActivityDate.toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" })}`
                        : "No activity yet"}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
