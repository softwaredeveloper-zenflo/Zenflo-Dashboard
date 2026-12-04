import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { DriverForm } from "@/components/driver-form";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { db } from "@/db";
import { drivers } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getCities, getHubs } from "@/lib/masters";
import type { DriverFormValues } from "@/lib/validation";

export const dynamic = "force-dynamic";

export default async function EditDriverPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("drivers", "edit");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [[d], cities, hubs] = await Promise.all([db.select().from(drivers).where(eq(drivers.id, id)).limit(1), getCities(), getHubs()]);
  if (!d) notFound();
  const defaults: DriverFormValues = {
    driverCode: d.driverCode,
    name: d.name,
    phone: d.phone,
    category: d.category,
    cityId: d.cityId ?? "",
    hubId: d.hubId ?? "",
    licenceNo: d.licenceNo ?? "",
    licenceExpiry: d.licenceExpiry ?? "",
    businessModel: d.businessModel ?? "",
    status: d.status,
    notes: d.notes ?? "",
  };
  return (
    <div>
      <PageHeader title={`Edit ${d.name}`} description={`Driver ID ${d.driverCode}`} />
      <Card>
        <CardContent className="pt-5">
          <DriverForm mode="edit" id={d.id} defaults={defaults} cities={cities} hubs={hubs} />
        </CardContent>
      </Card>
    </div>
  );
}
