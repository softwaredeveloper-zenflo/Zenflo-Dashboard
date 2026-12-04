import { desc, eq, ilike, sql, and, type SQL } from "drizzle-orm";
import { FilterBar, Pagination, SearchInput } from "@/components/list-tools";
import { Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import { requireAdminPage } from "@/lib/auth";
import { first, formatDateTime, pageNumber, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 100;

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminPage();
  const sp = await searchParams;
  const q = first(sp.q);
  const page = pageNumber(sp.page);
  const conds: SQL[] = [];
  if (q) conds.push(ilike(auditLogs.action, `%${q.replace(/[%_]/g, "")}%`));
  const where = conds.length ? and(...conds) : undefined;

  const [[{ total }], rows] = await Promise.all([
    db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(auditLogs).where(where),
    db
      .select({ a: auditLogs, by: users.fullName })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
  ]);

  return (
    <div>
      <PageHeader title="Audit log" description="Who did what, to which record, and when." />
      <Card>
        <FilterBar basePath="/settings/audit">
          <SearchInput value={q} placeholder="Action, e.g. movement or vehicle.status" />
        </FilterBar>
        {rows.length === 0 ? (
          <EmptyState title="No audit entries" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>User</Th>
                <Th>Action</Th>
                <Th>Record</Th>
                <Th>Details</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ a, by }) => (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(a.createdAt)}</Td>
                  <Td>{by ?? "System"}</Td>
                  <Td className="font-mono text-xs">{a.action}</Td>
                  <Td className="text-xs">
                    {a.entityType}
                    <span className="block font-mono text-muted-foreground">{a.entityId ?? ""}</span>
                  </Td>
                  <Td className="max-w-md">
                    <code className="block whitespace-pre-wrap break-all text-xs text-muted-foreground">{a.details ? JSON.stringify(a.details) : "-"}</code>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination basePath="/settings/audit" params={{ q }} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>
    </div>
  );
}
