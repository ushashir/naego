import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { getFund } from "@/lib/funds/funds";
import { listContributors } from "@/lib/funds/contributors";
import { listEarmarks } from "@/lib/funds/earmarks";
import { toJsonSafe } from "@/lib/db/json-safe";
import { NotFoundError, ForbiddenError } from "@/lib/http/errors";
import { EarmarksPanel, type EarmarkDTO } from "./earmarks-panel";

export default async function EarmarksPage({ params }: { params: Promise<{ fundId: string }> }) {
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

  const [earmarks, contributors] = await Promise.all([listEarmarks(db, session, fundId), listContributors(db, session, fundId)]);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div>
        <Link href={`/funds/${fundId}`} className="text-sm text-muted-foreground hover:underline">
          ← {fund.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Earmarks</h1>
      </div>
      <EarmarksPanel
        fundId={fundId}
        currency={fund.currency}
        earmarks={toJsonSafe(earmarks) as EarmarkDTO[]}
        contributors={contributors.map((c) => ({ id: c.id, displayName: c.displayName }))}
        isAdmin={session.role === "Admin"}
      />
    </main>
  );
}
