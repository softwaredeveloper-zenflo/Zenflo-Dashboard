import { desc } from "drizzle-orm";
import Link from "next/link";
import { retryTicketSync } from "@/actions/tickets";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { serviceFormSync } from "@/db/schema";
import { requireAdminPage } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function TicketSyncPage() {
  await requireAdminPage();
  const rows = await db.select().from(serviceFormSync).orderBy(desc(serviceFormSync.createdAt)).limit(200);
  return (
    <div>
      <PageHeader title="Service form synchronization log" description="Every Google Form response received by the platform (latest 200). Failed ones keep their data and can be retried." />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No responses received yet" hint="Install the Apps Script from docs/google-form-sync.gs on the form's response sheet." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Received</Th>
                <Th>Result</Th>
                <Th>Vehicle (as submitted)</Th>
                <Th>Error</Th>
                <Th>Attempts</Th>
                <Th>Action</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const p = r.payload as Record<string, unknown>;
                return (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
                    <Td>
                      <StatusBadge value={r.status} />
                    </Td>
                    <Td className="font-mono text-xs">{String(p["Vehicle Chessis no."] ?? p["Vehicle no."] ?? "-")}</Td>
                    <Td>{r.error ?? "-"}</Td>
                    <Td>{r.attempts}</Td>
                    <Td>
                      {r.status === "failed" ? (
                        <ActionForm action={retryTicketSync}>
                          <input type="hidden" name="syncId" value={r.id} />
                          <SubmitButton size="sm" variant="outline">
                            Retry
                          </SubmitButton>
                        </ActionForm>
                      ) : r.ticketId ? (
                        <Link href={`/tickets/${r.ticketId}`} className="text-primary hover:underline">
                          Open ticket
                        </Link>
                      ) : (
                        "-"
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
