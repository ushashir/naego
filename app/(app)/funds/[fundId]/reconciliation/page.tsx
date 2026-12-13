import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { getFund } from "@/lib/funds/funds";
import { listReconciliations } from "@/lib/funds/reconciliations";
import { toJsonSafe } from "@/lib/db/json-safe";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
import { ReconciliationPanel, type ReconciliationDTO } from "./reconciliation-panel";

export default async function ReconciliationPage({ params }: { params: Promise<{ fundId: string }> }) {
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

  const reconciliations = await listReconciliations(db, session, fundId);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div>
        <Link href={`/funds/${fundId}`} className="text-sm text-muted-foreground hover:underline">
          ← {fund.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Reconciliation</h1>
        <p className="text-sm text-muted-foreground">Compare the bank&apos;s stated balance against the ledger&apos;s own core pot.</p>
      </div>
      <ReconciliationPanel
        fundId={fundId}
        currency={fund.currency}
        reconciliations={toJsonSafe(reconciliations) as ReconciliationDTO[]}
        isAdmin={session.role === "Admin"}
      />
    </main>
  );
}
