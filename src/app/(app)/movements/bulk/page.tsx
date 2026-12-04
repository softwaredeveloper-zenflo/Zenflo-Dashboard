import { BulkMovementForm } from "@/components/bulk-movement-form";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";

export const dynamic = "force-dynamic";

export default async function BulkMovementPage() {
  await requirePage("movements", "create");
  const [cities, hubs] = await Promise.all([getCities(), getHubs()]);
  return (
    <div>
      <PageHeader
        title="Bulk movement request"
        description="Move many vehicles at once with the same type, destination, date and reason. Each vehicle is checked first; the approver gets one email for the whole batch."
      />
      <Card>
        <CardContent className="pt-5">
          <BulkMovementForm cities={cities} hubs={hubs} />
        </CardContent>
      </Card>
    </div>
  );
}
