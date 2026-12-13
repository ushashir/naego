import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { getFund } from "@/lib/funds/funds";
import { listContributors } from "@/lib/funds/contributors";
import { listObligations, netPositionByContributor } from "@/lib/funds/obligations";
import { listTransactions } from "@/lib/funds/transactions";
import { toJsonSafe } from "@/lib/db/json-safe";
import { formatKobo } from "@/lib/money";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
import { ObligationsPanel, type ObligationDTO } from "./obligations-panel";

export default async function ObligationsPage({ params }: { params: Promise<{ fundId: string }> }) {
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

  const [obligations, contributors, netPositions, ledger] = await Promise.all([
    listObligations(db, session, fundId),
    listContributors(db, session, fundId),
    netPositionByContributor(db, session, fundId),
    listTransactions(db, session, fundId, { page: 1, pageSize: 50, skip: 0, take: 50 }),
  ]);

  const money = (kobo: string) => formatKobo(BigInt(kobo), fund.currency);

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-8 p-8">
      <div>
        <Link href={`/funds/${fundId}`} className="text-sm text-muted-foreground hover:underline">
          ← {fund.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Obligations</h1>
      </div>

      <section>
        <h2 className="mb-3 text-lg font-medium">Net position</h2>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-2">Contributor</th>
                <th className="p-2 text-right">Owes</th>
                <th className="p-2 text-right">Owed</th>
                <th className="p-2 text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {netPositions.map((p) => (
                <tr key={p.contributorId} className="border-t">
                  <td className="p-2">{p.displayName}</td>
                  <td className="p-2 text-right">{money(p.owes)}</td>
                  <td className="p-2 text-right">{money(p.owed)}</td>
                  <td className="p-2 text-right">{money(p.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-medium">Obligations</h2>
        <ObligationsPanel
          fundId={fundId}
          currency={fund.currency}
          obligations={toJsonSafe(obligations) as ObligationDTO[]}
          contributors={contributors.map((c) => ({ id: c.id, displayName: c.displayName }))}
          transactions={(toJsonSafe(ledger.items) as { id: string; valueDate: string; type: string; amount: string }[]).map((t) => ({
            id: t.id,
            valueDate: t.valueDate,
            type: t.type,
            amount: t.amount,
          }))}
          isAdmin={session.role === "Admin"}
        />
      </section>
    </main>
  );
}
