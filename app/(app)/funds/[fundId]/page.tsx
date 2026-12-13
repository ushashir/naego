import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getFund } from "@/lib/funds/funds";
import { requireUser } from "@/lib/auth/session";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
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

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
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
          {session.role === "Admin" && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/funds/${fund.id}/settings`}>Settings</Link>
            </Button>
          )}
        </div>
      </div>

      {fund.description && <p>{fund.description}</p>}

      <p className="text-sm text-muted-foreground">
        Started {new Date(fund.startDate).toLocaleDateString("en-NG", { year: "numeric", month: "long", day: "numeric" })}
      </p>

      <p className="text-sm text-muted-foreground">
        The analytics dashboard for this fund isn&apos;t built yet; see <code>docs/PLAN.md</code> (PR 6).
      </p>
    </main>
  );
}
