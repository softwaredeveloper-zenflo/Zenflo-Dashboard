import { asc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { addCity, addHub, saveSettings, setHubType } from "@/actions/admin";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { db } from "@/db";
import { users, vehicles } from "@/db/schema";
import { getSettings } from "@/lib/audit";
import { requireAdminPage } from "@/lib/auth";
import { HUB_TYPES, HUB_TYPE_LABEL, SETTING_KEYS } from "@/lib/constants";
import { getCities, getHubs } from "@/lib/masters";
import { ReportRecipients } from "@/components/report-recipients";
import { getReportConfig } from "@/lib/reports/send";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireAdminPage();
  const [settings, activeUsers, cities, hubs, counts, report] = await Promise.all([
    getSettings(db, Object.values(SETTING_KEYS)),
    db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(eq(users.isActive, true)).orderBy(asc(users.fullName)),
    getCities(),
    getHubs(),
    db.select({ hubId: vehicles.hubId, n: sql<number>`count(*)`.mapWith(Number) }).from(vehicles).groupBy(vehicles.hubId),
    getReportConfig(),
  ]);
  const vehiclesAt = new Map(counts.map((c) => [c.hubId, c.n]));
  const webhookReady = !!process.env.SERVICE_FORM_WEBHOOK_SECRET;
  const viaGmail = !!process.env.SMTP_USER && !!process.env.SMTP_PASSWORD;
  const emailReady = viaGmail || (!!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM);

  return (
    <div className="space-y-5">
      <PageHeader title="Settings">
        <Link href="/settings/emails" className={buttonVariants({ variant: "outline" })}>
          Email log
        </Link>
        <Link href="/settings/audit" className={buttonVariants({ variant: "outline" })}>
          Audit log
        </Link>
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle>Approvals and notifications</CardTitle>
          <p className="text-sm text-muted-foreground">
            One account approves every vehicle movement, and one account approves every expense, across all cities and hubs. Create their logins in User
            Management, then select them here.
          </p>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveSettings} confirm="Save these settings?" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Movement approver account" hint="The only account that can approve or reject">
                <Select name="movementApproverUserId" defaultValue={settings[SETTING_KEYS.movementApproverUserId] ?? ""}>
                  <option value="">Not set</option>
                  {activeUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Movement approval email" hint="Blank = the approver account's own email">
                <Input name="movementApproverEmail" type="email" defaultValue={settings[SETTING_KEYS.movementApproverEmail] ?? ""} />
              </Field>
              <Field label="Service manager email (Sanjay Sir)" hint="Receives every new service ticket">
                <Input name="serviceManagerEmail" type="email" defaultValue={settings[SETTING_KEYS.serviceManagerEmail] ?? ""} />
              </Field>
              <Field label="Expense approver account" hint="The only account that can approve or reject expenses">
                <Select name="expenseApproverUserId" defaultValue={settings[SETTING_KEYS.expenseApproverUserId] ?? ""}>
                  <option value="">Not set</option>
                  {activeUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Expense approval email" hint="Receives every new expense. Blank = the approver account&apos;s own email">
                <Input name="expenseApproverEmail" type="email" defaultValue={settings[SETTING_KEYS.expenseApproverEmail] ?? ""} />
              </Field>
            </div>
            <SubmitButton>Save settings</SubmitButton>
          </ActionForm>
          <ul className="mt-4 space-y-1 text-sm text-muted-foreground">
            <li>
              Email sending:{" "}
              {emailReady
                ? `configured (${viaGmail ? `Gmail, ${process.env.SMTP_USER}` : "Resend"})`
                : "NOT configured - set SMTP_USER and SMTP_PASSWORD (Gmail) or RESEND_API_KEY and EMAIL_FROM. Emails are queued until then."}
            </li>
            <li>Service form webhook: {webhookReady ? "secret configured" : "NOT configured - set SERVICE_FORM_WEBHOOK_SECRET."} Endpoint: /api/integrations/service-form</li>
          </ul>
        </CardContent>
      </Card>

      <Card id="daily-report">
        <CardHeader>
          <CardTitle>Daily report email</CardTitle>
          <p className="text-sm text-muted-foreground">
            Every evening the team gets one email with the day&apos;s situation: fleet, service tickets, movements, drivers and expenses. Add the GM, managers,
            project managers, MIS executives and the service manager below. Preview it on the{" "}
            <Link href="/reports" className="font-medium text-primary underline">
              Reports
            </Link>{" "}
            page.
          </p>
          <p className="text-sm">
            {report.lastSent
              ? `Last sent: report for ${report.lastSent.day}, ${formatDateTime(report.lastSent.at)} (${report.lastSent.trigger === "auto" ? "automatic" : "sent by hand"}), delivered to ${report.lastSent.sent} of ${report.lastSent.recipients}.`
              : "Not sent yet."}
          </p>
        </CardHeader>
        <CardContent>
          <ReportRecipients initial={report.recipients} time={report.time} enabled={report.enabled} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cities and hubs</CardTitle>
          <p className="text-sm text-muted-foreground">The hub type decides which movement types can start or end there: Plant, Zenflo hub, Mega hub or Client hub. Change a hub's type in the table below.</p>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <ActionForm action={addCity} resetOnSuccess className="space-y-3 rounded-md border border-border p-4">
            <Field label="New city" required>
              <Input name="name" required />
            </Field>
            <SubmitButton variant="outline">Add city</SubmitButton>
          </ActionForm>
          <ActionForm action={addHub} resetOnSuccess className="space-y-3 rounded-md border border-border p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="City" required>
                <Select name="cityId" required defaultValue="">
                  <option value="">Select</option>
                  {cities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="New hub" required>
                <Input name="name" required />
              </Field>
              <Field label="Type" required>
                <Select name="hubType" defaultValue="hub">
                  {HUB_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {HUB_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <SubmitButton variant="outline">Add hub</SubmitButton>
          </ActionForm>
        </CardContent>
        <Table>
          <thead>
            <tr>
              <Th>City</Th>
              <Th>Hub</Th>
              <Th>Type</Th>
              <Th className="text-right">Vehicles</Th>
            </tr>
          </thead>
          <tbody>
            {hubs.map((h) => (
              <tr key={h.id}>
                <Td>{h.cityName}</Td>
                <Td>{h.name}</Td>
                <Td>
                  <ActionForm action={setHubType} className="flex items-center gap-2">
                    <input type="hidden" name="hubId" value={h.id} />
                    <Select name="hubType" defaultValue={h.hubType} aria-label={`Type of ${h.name}`} className="h-8 min-w-[12rem] py-0 text-sm">
                      {HUB_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {HUB_TYPE_LABEL[t]}
                        </option>
                      ))}
                    </Select>
                    <SubmitButton variant="outline" size="sm">
                      Save
                    </SubmitButton>
                  </ActionForm>
                </Td>
                <Td className="text-right tabular-nums">{vehiclesAt.get(h.id) ?? 0}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
