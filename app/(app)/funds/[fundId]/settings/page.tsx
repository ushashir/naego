import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { getFund } from "@/lib/funds/funds";
import { listContributors } from "@/lib/funds/contributors";
import { listFundMembers, listGrantableViewers } from "@/lib/funds/members";
import { toJsonSafe } from "@/lib/db/json-safe";
import { NotFoundError } from "@/lib/http/errors";
import { EditFundForm } from "./edit-fund-form";
import { ContributorsPanel, type ContributorDTO } from "./contributors-panel";
import { MembersPanel } from "./members-panel";
import type { FundSettings } from "@/lib/schemas/fund";

export default async function FundSettingsPage({ params }: { params: Promise<{ fundId: string }> }) {
  const { fundId } = await params;
  const session = await requireUser();

  if (session.role !== "Admin") {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <p className="text-muted-foreground">Only an admin can manage a fund&apos;s settings.</p>
      </main>
    );
  }

  let fund;
  try {
    fund = await getFund(db, session, fundId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }

  const [contributors, members, grantableUsers] = await Promise.all([
    listContributors(db, session, fundId),
    listFundMembers(db, session, fundId),
    listGrantableViewers(db, session, fundId),
  ]);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-10 p-8">
      <div>
        <h1 className="text-2xl font-semibold">{fund.name}</h1>
        <p className="text-sm text-muted-foreground">Settings</p>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Fund details</h2>
        <EditFundForm fund={{ ...fund, settings: fund.settings as FundSettings }} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Contributors</h2>
        <ContributorsPanel fundId={fundId} contributors={toJsonSafe(contributors) as ContributorDTO[]} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Viewer access</h2>
        <MembersPanel fundId={fundId} members={members} grantableUsers={grantableUsers} />
      </section>
    </main>
  );
}
