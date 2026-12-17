import { sql } from "drizzle-orm";
import { ArrowRight, Building2, Handshake, KeyRound } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { VehicleClassification, VehicleClassificationSkeleton } from "@/components/vehicle-classification";
import { db } from "@/db";
import { vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import type { SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

type ClientRow = { client: string | null; cats: string[] | null; total: number; deployed: number; idle: number; fit: number; unfit: number };

// Vehicle summary: type / variant counts and vehicles per client (Leasing and
// Renting). The full vehicle list with every detail is on /vehicles/list.
export default async function VehiclesSummaryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("vehicles");
  const sp = await searchParams;

  // Older links (dashboard tiles, reports, ...) open /vehicles with filters:
  // those are list views, so send them to the full list with the same filters.
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    for (const one of Array.isArray(v) ? v : [v]) if (one) q.append(k, one);
  }
  if (q.size) redirect(`/vehicles/list?${q.toString()}`);

  const rows = await db
    .select({
      model: vehicles.businessModel,
      client: sql<string | null>`nullif(trim(${vehicles.client}), '')`,
      // Vehicle types this client has (2w / 3w), shown in brackets.
      cats: sql<string[] | null>`array_remove(array_agg(distinct ${vehicles.category}::text), null)`,
      total: sql<number>`count(*)`.mapWith(Number),
      deployed: sql<number>`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`.mapWith(Number),
      idle: sql<number>`count(*) filter (where ${vehicles.deploymentStatus} = 'idle')`.mapWith(Number),
      fit: sql<number>`count(*) filter (where ${vehicles.condition} = 'fit')`.mapWith(Number),
      unfit: sql<number>`count(*) filter (where ${vehicles.condition} = 'unfit')`.mapWith(Number),
    })
    .from(vehicles)
    .groupBy(vehicles.businessModel, sql`2`)
    .orderBy(sql`3 desc`);

  // Rows without a client go last, just above the total.
  const byModel = (m: string) => rows.filter((r) => r.model === m).sort((a, b) => (a.client === null ? 1 : 0) - (b.client === null ? 1 : 0));
  const leasing = byModel("leasing");
  const renting = byModel("renting");
  const noModel = rows.filter((r) => r.model === null).reduce((s, r) => s + r.total, 0);
  const listLink = (o: { category: string; variant: string; condition?: string }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
    return `/vehicles/list?${p.toString()}`;
  };

  return (
    <div>
      <PageHeader title="Vehicle Management" description="Summary of all Zenflo vehicles. Open the full list for every vehicle's details.">
        {can(user, "vehicles", "create") ? (
          <>
            <Link href="/vehicles/import" className={buttonVariants({ variant: "outline" })}>
              Import Excel
            </Link>
            <Link href="/vehicles/bulk" className={buttonVariants({ variant: "outline" })}>
              Bulk add vehicles
            </Link>
            <Link href="/vehicles/new" className={buttonVariants({ variant: "outline" })}>
              Add vehicle
            </Link>
          </>
        ) : null}
        <Link href="/vehicles/list" className={buttonVariants()}>
          All vehicles <ArrowRight className="h-4 w-4" />
        </Link>
      </PageHeader>

      <Suspense fallback={<VehicleClassificationSkeleton />}>
        <VehicleClassification link={listLink} />
      </Suspense>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <ClientTable title="Leasing" model="leasing" icon={Handshake} rows={leasing} />
        <ClientTable title="Renting" model="renting" icon={KeyRound} rows={renting} />
      </div>
      {noModel ? (
        <p className="-mt-2 mb-5 text-sm text-muted-foreground">
          <Link href="/vehicles/list?model=none" className="font-medium text-slate-900 hover:underline">
            {noModel.toLocaleString("en-IN")} vehicle(s)
          </Link>{" "}
          have no business model set yet.
        </p>
      ) : null}

    </div>
  );
}

// One business model: a row per client with its vehicle count. Each number
// opens the full list filtered to that client.
function ClientTable({ title, model, icon: Icon, rows }: { title: string; model: string; icon: typeof Building2; rows: ClientRow[] }) {
  const sum = (k: "total" | "deployed" | "idle" | "fit" | "unfit") => rows.reduce((s, r) => s + r[k], 0);
  const href = (client: string | null, extra: Record<string, string> = {}) =>
    `/vehicles/list?${new URLSearchParams({ model, client: client ?? "none", ...extra }).toString()}`;
  const n = (v: number, to: string, tone = "text-slate-900") =>
    v ? (
      <Link href={to} className={`font-medium tabular-nums hover:underline ${tone}`}>
        {v.toLocaleString("en-IN")}
      </Link>
    ) : (
      <span className="tabular-nums text-muted-foreground">0</span>
    );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-teal-600" aria-hidden />
          {title}
          <span className="ml-auto text-sm font-normal text-muted-foreground">
            {sum("total").toLocaleString("en-IN")} vehicles · {rows.filter((r) => r.client).length} client(s)
          </span>
        </CardTitle>
      </CardHeader>
      {rows.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Client</Th>
              <Th className="text-right">Vehicles</Th>
              <Th className="text-right">Deployed</Th>
              <Th className="text-right">Idle</Th>
              <Th className="text-right">Unfit</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.client ?? "none"} className="hover:bg-muted/40">
                <Td className="font-medium">
                  {r.client ?? <span className="font-normal text-muted-foreground">No client</span>}
                  {r.cats?.length ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">({r.cats.sort().map((c) => c.toUpperCase()).join(" / ")})</span> : null}
                </Td>
                <Td className="text-right font-semibold">{n(r.total, href(r.client))}</Td>
                <Td className="text-right">{n(r.deployed, href(r.client, { deployment: "deployed" }), "text-teal-700")}</Td>
                <Td className="text-right">{n(r.idle, href(r.client, { deployment: "idle" }), "text-amber-700")}</Td>
                <Td className="text-right">{n(r.unfit, href(r.client, { condition: "unfit" }), "text-red-700")}</Td>
              </tr>
            ))}
            <tr className="border-t-2 border-border bg-slate-50 font-semibold">
              <Td>Total</Td>
              <Td className="text-right tabular-nums">{n(sum("total"), `/vehicles/list?model=${model}`)}</Td>
              <Td className="text-right tabular-nums">{n(sum("deployed"), `/vehicles/list?model=${model}&deployment=deployed`, "text-teal-700")}</Td>
              <Td className="text-right tabular-nums">{n(sum("idle"), `/vehicles/list?model=${model}&deployment=idle`, "text-amber-700")}</Td>
              <Td className="text-right tabular-nums">{n(sum("unfit"), `/vehicles/list?model=${model}&condition=unfit`, "text-red-700")}</Td>
            </tr>
          </tbody>
        </Table>
      ) : (
        <p className="px-6 pb-6 text-sm text-muted-foreground">No {title.toLowerCase()} vehicles yet.</p>
      )}
    </Card>
  );
}
