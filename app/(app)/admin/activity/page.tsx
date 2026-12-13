import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { listAuditLogs } from "@/lib/audit/query";
import { parsePagination } from "@/lib/http/pagination";
import { AuditLogFilterSchema } from "@/lib/schemas/audit-log";

type SearchParams = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ActivityLogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const session = await requireUser();
  const sp = await searchParams;

  const filter = AuditLogFilterSchema.parse({
    fundId: one(sp.fundId) || undefined,
    entityType: one(sp.entityType) || undefined,
    actorUserId: one(sp.actorUserId) || undefined,
    from: one(sp.from) || undefined,
    to: one(sp.to) || undefined,
  });

  const pagination = parsePagination(new URLSearchParams());
  const { items, total } = await listAuditLogs(db, session, filter, pagination);

  const actorIds = [...new Set(items.map((i) => i.actorUserId).filter((id): id is string => id !== null))];
  const actors = actorIds.length > 0 ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } }) : [];
  const emailById = new Map(actors.map((a) => [a.id, a.email]));

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-8">
      <div>
        <h1 className="text-2xl font-semibold">Activity log</h1>
        <p className="text-sm text-muted-foreground">
          {session.role === "Admin" ? "Every action across the app." : "Your own actions."}
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3 rounded-md border p-4 text-sm" method="get">
        <FilterField name="entityType" label="Entity type" defaultValue={filter.entityType} placeholder="Transaction" />
        <FilterField name="fundId" label="Fund ID" defaultValue={filter.fundId} />
        {session.role === "Admin" && <FilterField name="actorUserId" label="Actor user ID" defaultValue={filter.actorUserId} />}
        <FilterField name="from" label="From" defaultValue={filter.from} type="date" />
        <FilterField name="to" label="To" defaultValue={filter.to} type="date" />
        <button type="submit" className="h-10 rounded-md border bg-secondary px-4 text-sm font-medium">
          Filter
        </button>
      </form>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-secondary text-left">
            <tr>
              <th className="p-2">When</th>
              <th className="p-2">Actor</th>
              <th className="p-2">Action</th>
              <th className="p-2">Entity</th>
            </tr>
          </thead>
          <tbody>
            {items.map((log) => (
              <tr key={log.id} className="border-t align-top">
                <td className="p-2 whitespace-nowrap">{log.occurredAt.toLocaleString("en-NG")}</td>
                <td className="p-2">{log.actorUserId ? (emailById.get(log.actorUserId) ?? log.actorUserId) : "system"}</td>
                <td className="p-2">{log.action}</td>
                <td className="p-2">
                  {log.entityType}
                  {log.entityId && <span className="text-muted-foreground"> · {log.entityId.slice(0, 8)}</span>}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-muted-foreground">
                  No activity matches these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-sm text-muted-foreground">
        {total} total {total === 1 ? "entry" : "entries"}.
      </p>
    </main>
  );
}

function FilterField({
  name,
  label,
  defaultValue,
  placeholder,
  type = "text",
}: {
  name: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={name} className="font-medium">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="h-10 rounded-md border border-input bg-background px-3"
      />
    </div>
  );
}
