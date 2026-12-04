// Loads the service tickets already raised through the Google Form
// ("Form Responses 1", up to 2 Dec 2026). Run AFTER seed:vehicles so tickets
// link to their vehicles. Safe to re-run: existing responses are skipped.
// No notification emails are sent for historical tickets.
import { readFileSync } from "node:fs";
import path from "node:path";
import { closeDb } from "@/db";
import { ingestTicket } from "@/lib/tickets/ingest";

async function main() {
  const file = "data/service-tickets-to-2026-12-02.json";
  const rows: Record<string, unknown>[] = JSON.parse(readFileSync(path.join(process.cwd(), file), "utf8"));
  let created = 0;
  let duplicate = 0;
  const failed: string[] = [];
  for (const row of rows) {
    try {
      const r = await ingestTicket(row, { notify: false });
      r.status === "created" ? created++ : duplicate++;
    } catch (e) {
      failed.push(`row ${row.__row}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  console.log(`Tickets created ${created}, already present ${duplicate}, failed ${failed.length} (of ${rows.length})`);
  failed.slice(0, 30).forEach((f) => console.log("  " + f));
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
