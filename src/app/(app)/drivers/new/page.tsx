import { DriverForm } from "@/components/driver-form";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";
import type { DriverFormValues } from "@/lib/validation";

export const dynamic = "force-dynamic";

export default async function NewDriverPage() {
  await requirePage("drivers", "create");
  const [cities, hubs] = await Promise.all([getCities(), getHubs()]);
  const defaults = {
    driverCode: "",
    name: "",
    phone: "",
    category: "",
    cityId: "",
    hubId: "",
    licenceNo: "",
    licenceExpiry: "",
    businessModel: "",
    status: "active",
    notes: "",
  } as unknown as DriverFormValues;
  return (
    <div>
      <PageHeader title="Add driver" />
      <Card>
        <CardContent className="pt-5">
          <DriverForm mode="create" defaults={defaults} cities={cities} hubs={hubs} />
        </CardContent>
      </Card>
    </div>
  );
}
