import Link from "next/link";
import { BulkDriverForm } from "@/components/bulk-driver-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { MAX_BULK_DRIVERS } from "@/lib/drivers/bulk-add";

export const dynamic = "force-dynamic";

export default async function BulkAddDriversPage() {
  await requirePage("drivers", "create");
  return (
    <div className="space-y-5">
      <PageHeader title="Bulk add drivers" description={`Add up to ${MAX_BULK_DRIVERS.toLocaleString("en-IN")} drivers at once, in the driver sheet's layout ("Rental Pro" tab). Each driver gets the vehicle in their row. Every row is checked first; existing Driver IDs are never overwritten.`}>
        <Link href="/drivers" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to drivers
        </Link>
      </PageHeader>
      <Card>
        <CardContent className="pt-5">
          <BulkDriverForm />
        </CardContent>
      </Card>
    </div>
  );
}
