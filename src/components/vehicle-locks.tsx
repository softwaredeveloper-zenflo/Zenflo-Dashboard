import { releaseVehicleField } from "@/actions/vehicles";
import { formatDateTime } from "@/lib/utils";
import { LOCKABLE_LABEL, type AppLocks } from "@/lib/vehicles/locks";
import { ActionForm, SubmitButton } from "./action-form";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

// Fields of this vehicle that were changed in the app and are therefore no
// longer overwritten by the Google Sheet sync, with a button to hand each one
// back to the sheet. Partner fields (registration status, hub) are folded into
// their main field.
export function VehicleLocks({ vehicleId, locks, canEdit }: { vehicleId: string; locks: AppLocks | null; canEdit: boolean }) {
  const entries = Object.entries(locks ?? {}).filter(([f]) => f in LOCKABLE_LABEL);
  if (!entries.length) return null;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Edited in the app</CardTitle>
        <p className="text-sm text-muted-foreground">
          These fields were changed here, so the Google Sheet sync no longer overwrites them for this vehicle. Hand a field back to the sheet and the next sync (within 15 minutes) uses the
          sheet&apos;s value again.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {entries.map(([field, l]) => (
            <li key={field} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-xs font-medium text-teal-800 ring-1 ring-teal-200">Edited in app</span>
              <span className="font-medium">{LOCKABLE_LABEL[field]}</span>
              <span className="text-muted-foreground">
                by {l.byName}, {formatDateTime(l.at)}
              </span>
              {canEdit ? (
                <ActionForm action={releaseVehicleField} confirm={`Let the Google Sheet control ${LOCKABLE_LABEL[field]} again? The next sync may change it.`} className="ml-auto">
                  <input type="hidden" name="vehicleId" value={vehicleId} />
                  <input type="hidden" name="field" value={field} />
                  <SubmitButton variant="outline" size="sm">
                    Let the sheet control it again
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
