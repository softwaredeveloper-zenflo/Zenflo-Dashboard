import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { MovementForm } from "@/components/movement-form";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";
import { first, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function NewMovementPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePage("movements", "create");
  const sp = await searchParams;
  const [cities, hubs] = await Promise.all([getCities(), getHubs()]);
  return (
    <div>
      <PageHeader
        title="New movement request"
        description="Enter the chassis number; the vehicle's current city, hub and driver are filled in from the records. The request goes to the approver by email."
      />
      <Card>
        <CardContent className="pt-5">
          <MovementForm cities={cities} hubs={hubs} initialChassis={first(sp.chassis) || undefined} />
        </CardContent>
      </Card>
    </div>
  );
}
