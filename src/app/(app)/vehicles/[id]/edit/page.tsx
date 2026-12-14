import { and, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { VehicleForm } from "@/components/vehicle-form";
import { VehicleLocationCard } from "@/components/vehicle-location-card";
import { VehicleLocks } from "@/components/vehicle-locks";
import { VehicleStatusCard } from "@/components/vehicle-status-card";
import { db } from "@/db";
import { drivers, vehicleAssignments, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";
import type { VehicleFormValues } from "@/lib/validation";

export const dynamic = "force-dynamic";

// Everything about a vehicle can be changed here: details, status, and city /
// hub. Each change is saved with the editor's name, and the Google Sheet sync
// stops overwriting the changed fields (see src/lib/vehicles/locks.ts).
export default async function EditVehiclePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("vehicles", "edit");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [[v], [active], cityList, hubList] = await Promise.all([
    db.select().from(vehicles).where(eq(vehicles.id, id)).limit(1),
    db
      .select({ driverName: drivers.name, driverCode: drivers.driverCode })
      .from(vehicleAssignments)
      .innerJoin(drivers, eq(drivers.id, vehicleAssignments.driverId))
      .where(and(eq(vehicleAssignments.vehicleId, id), isNull(vehicleAssignments.unassignedAt)))
      .limit(1),
    getCities(),
    getHubs(),
  ]);
  if (!v) notFound();
  const s = (x: string | null) => x ?? "";
  const defaults = {
    chassisNo: v.chassisNo,
    registrationNo: s(v.registrationNo),
    category: s(v.category),
    variant: s(v.variant),
    make: s(v.make),
    model: s(v.model),
    owner: s(v.owner),
    client: s(v.client),
    businessModel: s(v.businessModel),
    deploymentStatus: v.deploymentStatus,
    condition: v.condition,
    cityId: s(v.cityId),
    hubId: s(v.hubId),
    areaManager: s(v.areaManager),
    areaManagerContact: s(v.areaManagerContact),
    insuranceExpiry: s(v.insuranceExpiry),
    insuranceNote: s(v.insuranceNote),
    fleetAge: s(v.fleetAge),
    dispatchDate: s(v.dispatchDate),
    invoiceNumber: s(v.invoiceNumber),
    invoiceDate: s(v.invoiceDate),
    iotMake: s(v.iotMake),
    iotNumber: s(v.iotNumber),
    statusNote: s(v.statusNote),
    otherRemark: s(v.otherRemark),
    remark: s(v.remark),
  } as unknown as VehicleFormValues;

  return (
    <div className="space-y-5">
      <PageHeader title={`Edit ${v.registrationNo ?? v.chassisNo}`} description={`Chassis ${v.chassisNo}. Fields you change here are kept even if the Google Sheet says otherwise.`}>
        <a href="#status" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Status
        </a>
        <a href="#location" className={buttonVariants({ variant: "outline", size: "sm" })}>
          City and hub
        </a>
        <Link href={`/vehicles/${v.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Back to vehicle
        </Link>
      </PageHeader>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Vehicle details</CardTitle>
        </CardHeader>
        <CardContent>
          <VehicleForm mode="edit" id={v.id} defaults={defaults} cities={[]} hubs={[]} />
        </CardContent>
      </Card>
      <VehicleStatusCard v={v} active={active ?? null} />
      <VehicleLocationCard vehicleId={v.id} cityId={v.cityId} hubId={v.hubId} cities={cityList} hubs={hubList} />
      <VehicleLocks vehicleId={v.id} locks={v.appLocked} canEdit={!!user} />
    </div>
  );
}
