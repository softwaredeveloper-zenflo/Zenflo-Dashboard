import { PageHeader, Card, CardContent } from "@/components/ui/card";
import { VehicleForm } from "@/components/vehicle-form";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";
import type { VehicleFormValues } from "@/lib/validation";

export const dynamic = "force-dynamic";

export default async function NewVehiclePage() {
  await requirePage("vehicles", "create");
  const [cities, hubs] = await Promise.all([getCities(), getHubs()]);
  const defaults = {
    chassisNo: "",
    registrationNo: "",
    category: "",
    variant: "",
    make: "",
    model: "",
    owner: "",
    client: "",
    businessModel: "",
    deploymentStatus: "idle",
    condition: "fit",
    cityId: "",
    hubId: "",
    areaManager: "",
    areaManagerContact: "",
    insuranceExpiry: "",
    insuranceNote: "",
    fleetAge: "",
    dispatchDate: "",
    invoiceNumber: "",
    invoiceDate: "",
    iotMake: "",
    iotNumber: "",
    statusNote: "",
    otherRemark: "",
    remark: "",
  } as unknown as VehicleFormValues;
  return (
    <div>
      <PageHeader title="Add vehicle" />
      <Card>
        <CardContent className="pt-5">
          <VehicleForm mode="create" defaults={defaults} cities={cities} hubs={hubs} />
        </CardContent>
      </Card>
    </div>
  );
}
