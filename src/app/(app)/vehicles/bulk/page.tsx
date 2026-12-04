import Link from "next/link";
import { BulkVehicleForm } from "@/components/bulk-vehicle-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";
import { MAX_BULK_VEHICLES } from "@/lib/vehicles/bulk-add";

export const dynamic = "force-dynamic";

export default async function BulkAddVehiclesPage() {
  await requirePage("vehicles", "create");
  const [cities, hubs] = await Promise.all([getCities(), getHubs()]);
  return (
    <div className="space-y-5">
      <PageHeader title="Bulk add vehicles" description={`Add up to ${MAX_BULK_VEHICLES.toLocaleString("en-IN")} vehicles at once from the Excel template. Every row is checked first; existing chassis numbers are never overwritten.`}>
        <Link href="/vehicles/import" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Import the master sheet instead
        </Link>
        <Link href="/vehicles" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to vehicles
        </Link>
      </PageHeader>
      <Card>
        <CardContent className="pt-5">
          <BulkVehicleForm cities={cities} hubs={hubs} />
        </CardContent>
      </Card>
    </div>
  );
}
