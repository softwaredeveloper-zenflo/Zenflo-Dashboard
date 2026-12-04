import { changeVehicleStatus } from "@/actions/vehicles";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import {
  BUSINESS_MODELS,
  BUSINESS_MODEL_LABEL,
  CONDITIONS,
  CONDITION_LABEL,
  DEPLOYMENT_LABEL,
  DEPLOYMENT_STATUSES,
  type BusinessModel,
  type Condition,
  type DeploymentStatus,
} from "@/lib/constants";

// "Change status" card: business model, deployment status and condition,
// with a reason and the driver-assignment decision. Used on the vehicle page
// and the edit page.
export function VehicleStatusCard({
  v,
  active,
}: {
  v: {
    id: string;
    businessModel: BusinessModel | null;
    deploymentStatus: DeploymentStatus;
    condition: Condition;
  };
  active?: { driverName: string; driverCode: string } | null;
}) {
  return (
    <Card id="status" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Change status</CardTitle>
        <p className="text-sm text-muted-foreground">
          Business model, deployment status and condition are separate. Every
          change is saved to the status history with your name and reason.
        </p>
      </CardHeader>
      <CardContent>
        <ActionForm
          action={changeVehicleStatus}
          confirm="Save this status change?"
          className="space-y-4"
        >
          <input type="hidden" name="vehicleId" value={v.id} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Business model">
              <Select name="businessModel" defaultValue={v.businessModel ?? ""}>
                <option value="">Not set</option>
                {BUSINESS_MODELS.map((b) => (
                  <option key={b} value={b}>
                    {BUSINESS_MODEL_LABEL[b]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Deployment status">
              <Select name="deploymentStatus" defaultValue={v.deploymentStatus}>
                {DEPLOYMENT_STATUSES.map((d) => (
                  <option key={d} value={d}>
                    {DEPLOYMENT_LABEL[d]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Vehicle condition">
              <Select name="condition" defaultValue={v.condition}>
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {CONDITION_LABEL[c]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {active ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
              <p className="text-sm font-medium text-amber-900">
                This vehicle is assigned to {active.driverName} (
                {active.driverCode}). If you change deployment status or
                condition, decide what happens to the assignment.
              </p>
              <Select
                name="assignmentDecision"
                defaultValue=""
                className="mt-2 max-w-sm bg-white"
              >
                <option value="">Choose...</option>
                <option value="keep">Keep the assignment</option>
                <option value="end">End the assignment</option>
              </Select>
            </div>
          ) : null}
          <Field label="Reason" required>
            <Input
              name="reason"
              required
              placeholder="Why is the status changing?"
            />
          </Field>
          <SubmitButton>Save status</SubmitButton>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
