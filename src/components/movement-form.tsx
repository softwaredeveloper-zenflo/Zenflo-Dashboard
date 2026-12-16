"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import * as React from "react";
import { useForm } from "react-hook-form";
import { createMovement, lookupVehicleByChassis, type VehicleLookup } from "@/actions/movements";
import { BUSINESS_MODEL_LABEL, CATEGORY_LABEL, HUB_TYPE_LABEL, MOVEMENT_TYPE_LABEL, REQUESTABLE_MOVEMENT_TYPES, type BusinessModel, type Category, type HubType } from "@/lib/constants";
import { destinationAllowed } from "@/lib/rules";
import { movementSchema, type MovementFormValues } from "@/lib/validation";
import { FormMessage, toFormData, useActionSubmit } from "./action-form";
import { Button, buttonVariants } from "./ui/button";
import { StatusBadge } from "./ui/card";
import { Field, Input, Select, Textarea } from "./ui/form";

const TYPE_HINT: Record<(typeof REQUESTABLE_MOVEMENT_TYPES)[number], string> = {
  hub_to_hub: "From one hub to a Zenflo hub or Mega hub. Cannot start at the Plant.",
  plant_to_operation: "Vehicle is at the Plant and goes to a Zenflo hub or Mega hub for operations.",
  plant_to_leasing: "Vehicle is at the Plant and goes to a leasing client's hub (customer's own parking).",
  operation_to_megahub: "Vehicle is in operations (hub or client site) and goes to a Mega hub.",
  megahub_to_operation: "Vehicle is at a Mega hub and goes back to a Zenflo hub for operations.",
  client_to_zenflo_hub: "Vehicle is at a client hub (customer's own parking) and comes back to a Zenflo hub or Mega hub.",
};

export function MovementForm({
  cities,
  hubs,
  initialChassis,
}: {
  cities: { id: string; name: string }[];
  hubs: { id: string; cityId: string; name: string; hubType: HubType }[];
  initialChassis?: string;
}) {
  const { register, handleSubmit, watch, getValues, setValue, formState } = useForm<MovementFormValues>({
    resolver: zodResolver(movementSchema),
    defaultValues: {
      chassisNo: initialChassis ?? "",
      movementType: "" as MovementFormValues["movementType"],
      toCityId: "",
      toHubId: "",
      purpose: "",
      estimatedCost: "",
      proposedDate: "",
      reason: "",
      remarks: "",
    },
  });
  const e = formState.errors;
  const { result, submit } = useActionSubmit(createMovement);
  const [vehicle, setVehicle] = React.useState<VehicleLookup | null>(null);
  const [lookupError, setLookupError] = React.useState<string | null>(null);
  const [looking, setLooking] = React.useState(false);

  const type = watch("movementType");
  const toCityId = watch("toCityId");
  // Only offer destinations that fit the chosen movement type.
  const fits = (h: { hubType: HubType }) => !type || destinationAllowed(type, h.hubType);
  const destinationHubs = hubs.filter((h) => h.cityId === toCityId && fits(h));
  const destinationCities = cities.filter((c) => hubs.some((h) => h.cityId === c.id && fits(h)));
  const noMegaHub = type === "operation_to_megahub" && destinationCities.length === 0;

  async function findVehicle() {
    setLooking(true);
    setLookupError(null);
    const r = await lookupVehicleByChassis(getValues("chassisNo"));
    setLooking(false);
    if (r.ok) {
      const v = r.data as VehicleLookup;
      setVehicle(v);
      setValue("chassisNo", v.chassisNo);
    } else {
      setVehicle(null);
      setLookupError(r.error);
    }
  }

  React.useEffect(() => {
    if (initialChassis) void findVehicle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <form onSubmit={handleSubmit((values) => submit(toFormData(values)))} className="space-y-6">
      <div className="rounded-lg border border-border p-4">
        <p className="text-sm font-semibold">1. Find the vehicle by chassis number</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="flex-1">
            <Input
              {...register("chassisNo")}
              placeholder="e.g. MD9ZNSYV25A624025"
              autoCapitalize="characters"
              onKeyDown={(ev) => {
                if (ev.key === "Enter") {
                  ev.preventDefault();
                  void findVehicle();
                }
              }}
            />
            {e.chassisNo ? <p className="mt-1 text-xs text-destructive">{e.chassisNo.message}</p> : null}
            {lookupError ? <p className="mt-1 text-xs text-destructive">{lookupError}</p> : null}
          </div>
          <Button type="button" variant="outline" onClick={findVehicle} disabled={looking}>
            {looking ? "Searching..." : "Find vehicle"}
          </Button>
        </div>

        {vehicle ? (
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-muted/50 p-3 text-sm sm:grid-cols-4">
            <Info label="Registration no.">{vehicle.registrationNo ?? "Not registered"}</Info>
            <Info label="Category / variant">
              {vehicle.category ? CATEGORY_LABEL[vehicle.category as Category] : "-"} {vehicle.variant ? `/ ${vehicle.variant}` : ""}
            </Info>
            <Info label="Current city">{vehicle.cityName ?? "Not recorded"}</Info>
            <Info label="Current hub">
              {vehicle.hubName ?? "Not recorded"}
              {vehicle.hubType ? <span className="block text-xs text-muted-foreground">{HUB_TYPE_LABEL[vehicle.hubType as HubType]}</span> : null}
            </Info>
            <Info label="Business model">{vehicle.businessModel ? BUSINESS_MODEL_LABEL[vehicle.businessModel as BusinessModel] : "Not set"}</Info>
            <Info label="Deployment">
              <StatusBadge value={vehicle.deploymentStatus} />
            </Info>
            <Info label="Condition">
              <StatusBadge value={vehicle.condition} />
            </Info>
            <Info label="Assigned driver">{vehicle.driver ?? "None"}</Info>
            {vehicle.openMovement ? (
              <p className="col-span-full rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                This vehicle already has an open movement request. A new one cannot be raised until it is completed or rejected.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <fieldset disabled={!vehicle || vehicle.openMovement} className="space-y-4 rounded-lg border border-border p-4 disabled:opacity-60">
        <p className="text-sm font-semibold">2. Movement details</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Movement type" required error={e.movementType?.message} hint={type ? TYPE_HINT[type] : undefined}>
            <Select
              {...register("movementType", {
                onChange: () => {
                  setValue("toCityId", "");
                  setValue("toHubId", "");
                },
              })}
            >
              <option value="">Select</option>
              {REQUESTABLE_MOVEMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Destination city"
            required
            error={e.toCityId?.message ?? (noMegaHub ? "No hub is marked as Mega hub yet. An admin can set a hub's type in Settings > Cities and hubs." : undefined)}
          >
            <Select {...register("toCityId", { onChange: () => setValue("toHubId", "") })}>
              <option value="">Select</option>
              {destinationCities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Destination hub" required error={e.toHubId?.message}>
            <Select {...register("toHubId")} disabled={!toCityId}>
              <option value="">{toCityId ? "Select" : "Select a city first"}</option>
              {destinationHubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Proposed movement date" required error={e.proposedDate?.message}>
            <Input type="date" {...register("proposedDate")} />
          </Field>
          <Field label="Cost needed for the movement (₹)" required error={e.estimatedCost?.message} hint="Enter 0 if there is no cost">
            <Input {...register("estimatedCost")} inputMode="decimal" placeholder="0" />
          </Field>
          <Field label="Purpose of movement" required error={e.purpose?.message}>
            <Input {...register("purpose")} placeholder="e.g. Client deployment, repair at plant" />
          </Field>
        </div>
        <Field label="Reason for movement" required error={e.reason?.message}>
          <Textarea {...register("reason")} />
        </Field>
        <Field label="Additional remarks" error={e.remarks?.message}>
          <Textarea {...register("remarks")} />
        </Field>
      </fieldset>

      <FormMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" disabled={formState.isSubmitting || !vehicle || vehicle.openMovement}>
          {formState.isSubmitting ? "Submitting..." : "Submit for approval"}
        </Button>
        <Link href="/movements" className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-0.5 font-medium">{children}</div>
    </div>
  );
}
