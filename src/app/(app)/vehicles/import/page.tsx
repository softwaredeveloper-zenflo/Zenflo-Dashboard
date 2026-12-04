import { desc } from "drizzle-orm";
import { syncVehicleSheetNow } from "@/actions/vehicles";
import { ImportForm } from "@/components/import-form";
import { SheetSync } from "@/components/sheet-sync";
import { Badge, Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { importIssues } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { lastSheetSync } from "@/lib/import/sheet-sync";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ImportVehiclesPage() {
  await requirePage("vehicles", "create");
  const [recent, last] = await Promise.all([db.select().from(importIssues).orderBy(desc(importIssues.createdAt)).limit(100), lastSheetSync()]);
  const sheetId = process.env.GOOGLE_SHEET_ID?.trim();
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit` : null;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Vehicle data from the Google Sheet"
        description='The "Zenflo Vehicle Master" Google Sheet is the master copy. Missing values stay blank; nothing is guessed.'
      />
      <Card>
        <CardHeader>
          <CardTitle>Google Sheet sync</CardTitle>
          <p className="text-sm text-muted-foreground">
            Runs automatically every 15 minutes. New chassis numbers are added and changed details are updated; each change is saved in the
            vehicle&apos;s status history as &quot;Google Sheet sync&quot;. Driver assignments are never ended by a sync.
          </p>
        </CardHeader>
        <CardContent>
          <SheetSync last={last} sheetUrl={sheetUrl} action={syncVehicleSheetNow} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Upload an Excel file</CardTitle>
          <p className="text-sm text-muted-foreground">Adds vehicles that are not in the platform yet. Existing chassis numbers are skipped, never overwritten.</p>
        </CardHeader>
        <CardContent>
          <ImportForm />
        </CardContent>
      </Card>
      {recent.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Rows that need review (latest 100)</CardTitle>
            <p className="text-sm text-muted-foreground">Open the vehicle by chassis number in Vehicle Management to correct it.</p>
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>Found</Th>
                <Th>Excel row</Th>
                <Th>Chassis no.</Th>
                <Th>Type</Th>
                <Th>What to correct</Th>
              </tr>
            </thead>
            <tbody>
              {recent.map((i) => (
                <tr key={i.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(i.createdAt)}</Td>
                  <Td>{i.rowNumber ?? "-"}</Td>
                  <Td className="font-mono text-xs">{i.chassisNo ?? "-"}</Td>
                  <Td>
                    <Badge tone={i.severity === "error" ? "red" : "amber"}>{i.severity === "error" ? "Skipped" : "Review"}</Badge>
                  </Td>
                  <Td>{i.message}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
