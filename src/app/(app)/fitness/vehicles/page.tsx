import { ArrowLeft, ExternalLink, Wrench } from "lucide-react";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { fitnessSheetLink, getFitnessPlan, weekDates } from "@/lib/fitness/plan";
import { cn, first, formatDateTime, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

// Every vehicle planned for a week in the Unfit → Fit plan, pending first.
export default async function FitnessVehiclesPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePage("tickets");
  // ?refresh=1 reads the sheet now instead of the 30-second copy.
  const { plan, error } = await getFitnessPlan(first((await searchParams).refresh) === "1");
  const link = fitnessSheetLink();

  return (
    <div className="space-y-3">
      <PageHeader
        title="Vehicles in the Unfit → Fit plan"
        description={plan ? `${plan.assigned} vehicles planned: ${plan.fixed} fixed, ${plan.pending} pending. Pending first in each week. Read from the sheet ${formatDateTime(plan.readAt)}.` : undefined}
      >
        <Link href="/fitness" className={buttonVariants({ variant: "outline" })}>
          <ArrowLeft className="h-4 w-4" /> Summary
        </Link>
        {/* Re-reads the page from the server every 30 seconds while the tab is open. */}
        <LiveRefresh seconds={30} />
        {link ? (
          <a href={link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
            Open sheet <ExternalLink className="h-4 w-4" />
          </a>
        ) : null}
      </PageHeader>

      {!plan || !plan.vehicles.length ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <Wrench className="h-8 w-8 text-teal-600" aria-hidden />
            <p className="text-base font-semibold">{plan ? "No vehicles are planned for a week yet" : "The Unfit → Fit plan could not be loaded"}</p>
            <p className="max-w-md text-sm text-muted-foreground">{plan ? 'Put "Week 1", "Week 2" ... in the Phase column of the "Unfit to Fit" tab.' : error}</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Week</Th>
                <Th>Chassis</Th>
                <Th>Vehicle no.</Th>
                <Th>Variant</Th>
                <Th>Client</Th>
                <Th>City</Th>
                <Th>Hub</Th>
                <Th className="text-right">Est. cost</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {plan.vehicles.map((v) => (
                <tr key={v.chassis}>
                  <Td className="whitespace-nowrap font-medium">
                    {v.phase}
                    {v.phase && weekDates(v.phase) ? <span className="ml-1.5 font-normal text-muted-foreground">({weekDates(v.phase)})</span> : null}
                  </Td>
                  <Td className="font-mono text-xs">{v.chassis}</Td>
                  <Td>{v.registration ?? "-"}</Td>
                  <Td>{v.variant ?? "-"}</Td>
                  <Td>{v.client ?? "-"}</Td>
                  <Td>{v.city}</Td>
                  <Td>{v.hub}</Td>
                  <Td className="text-right tabular-nums">{v.cost ? rupees(v.cost) : "-"}</Td>
                  <Td>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", v.fixed ? "bg-teal-50 text-teal-700" : "bg-red-50 text-red-700")}>{v.fixed ? "Fixed" : "Pending"}</span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}
