import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { listAuditLogs } from "@/lib/audit/query";

export default async function TransactionHistoryPage({
  params,
}: {
  params: Promise<{ fundId: string; transactionId: string }>;
}) {
  const { fundId, transactionId } = await params;
  const session = await requireUser();

  const { items } = await listAuditLogs(
    db,
    session,
    { entityType: "Transaction", entityId: transactionId },
    { page: 1, pageSize: 100, skip: 0, take: 100 },
  );

  const actorIds = [...new Set(items.map((i) => i.actorUserId).filter((id): id is string => id !== null))];
  const actors = actorIds.length > 0 ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } }) : [];
  const emailById = new Map(actors.map((a) => [a.id, a.email]));

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div>
        <Link href={`/funds/${fundId}/ledger`} className="text-sm text-muted-foreground hover:underline">
          ← Back to ledger
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Transaction history</h1>
        {session.role !== "Admin" && (
          <p className="text-sm text-muted-foreground">Showing only your own changes to this transaction.</p>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-muted-foreground">No history to show{session.role !== "Admin" ? " for your account" : ""}.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((log) => (
            <li key={log.id} className="rounded-md border p-3 text-sm">
              <div className="flex justify-between">
                <span className="font-medium">{log.action}</span>
                <span className="text-muted-foreground">{log.occurredAt.toLocaleString("en-NG")}</span>
              </div>
              <p className="text-muted-foreground">By {log.actorUserId ? (emailById.get(log.actorUserId) ?? log.actorUserId) : "system"}</p>
              {log.beforeJson !== null && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-muted-foreground">Before</summary>
                  <pre className="mt-1 overflow-x-auto rounded bg-secondary p-2 text-xs">{JSON.stringify(log.beforeJson, null, 2)}</pre>
                </details>
              )}
              {log.afterJson !== null && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-muted-foreground">After</summary>
                  <pre className="mt-1 overflow-x-auto rounded bg-secondary p-2 text-xs">{JSON.stringify(log.afterJson, null, 2)}</pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
