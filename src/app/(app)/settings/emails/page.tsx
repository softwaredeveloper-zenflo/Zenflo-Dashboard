import { desc } from "drizzle-orm";
import { retryEmail } from "@/actions/admin";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { emailOutbox } from "@/db/schema";
import { requireAdminPage } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function EmailLogPage() {
  await requireAdminPage();
  const rows = await db.select().from(emailOutbox).orderBy(desc(emailOutbox.createdAt)).limit(200);
  return (
    <div>
      <PageHeader title="Email delivery log" description="Latest 200 notifications. Failed emails are retried automatically; you can also retry one here. The record behind a failed email is always saved." />
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No emails queued yet" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Queued</Th>
                <Th>To</Th>
                <Th>Subject</Th>
                <Th>Status</Th>
                <Th>Attempts</Th>
                <Th>Sent / error</Th>
                <Th>Action</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(e.createdAt)}</Td>
                  <Td>{e.toEmail}</Td>
                  <Td>{e.subject}</Td>
                  <Td>
                    <StatusBadge value={e.status} />
                  </Td>
                  <Td>{e.attempts}</Td>
                  <Td className="max-w-xs text-xs">{e.status === "sent" ? formatDateTime(e.sentAt) : e.lastError ?? "-"}</Td>
                  <Td>
                    {e.status === "failed" ? (
                      <ActionForm action={retryEmail}>
                        <input type="hidden" name="emailId" value={e.id} />
                        <SubmitButton size="sm" variant="outline">
                          Retry
                        </SubmitButton>
                      </ActionForm>
                    ) : (
                      "-"
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
