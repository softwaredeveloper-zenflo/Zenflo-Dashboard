"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useForm, type Resolver } from "react-hook-form";
import { createVehicle, updateVehicle } from "@/actions/vehicles";
import { BUSINESS_MODELS, BUSINESS_MODEL_LABEL, CATEGORIES, CATEGORY_LABEL, CONDITIONS, CONDITION_LABEL, DEPLOYMENT_LABEL, DEPLOYMENT_STATUSES } from "@/lib/constants";
import { vehicleEditSchema, vehicleSchema, type VehicleFormValues } from "@/lib/validation";
import { FormMessage, toFormData, useActionSubmit } from "./action-form";
import { Button, buttonVariants } from "./ui/button";
import { Field, Input, Select, Textarea } from "./ui/form";

export function VehicleForm({
  mode,
  id,
  defaults,
  cities,
  hubs,
}: {
  mode: "create" | "edit";
  id?: string;
  defaults: VehicleFormValues;
  cities: { id: string; name: string }[];
  hubs: { id: string; cityId: string; name: string }[];
}) {
  const form = useForm<VehicleFormValues>({
    resolver: zodResolver(mode === "edit" ? vehicleEditSchema : vehicleSchema) as unknown as Resolver<VehicleFormValues>,
    defaultValues: defaults,
  });
  const { register, handleSubmit, watch, formState } = form;
  const e = formState.errors;
  const { result, submit } = useActionSubmit(mode === "edit" ? updateVehicle : createVehicle);
  const cityId = watch("cityId");
  const cityHubs = hubs.filter((h) => h.cityId === cityId);

  return (
    <form
      onSubmit={handleSubmit((values) => {
        const note = (document.getElementById("changeNote") as HTMLTextAreaElement | null)?.value ?? "";
        return submit(toFormData(values, id ? { id, changeNote: note } : undefined));
      })} className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <h3 className="col-span-full text-xs font-semibold uppercase tracking-wide text-muted-foreground">Identity</h3>
        <Field label="Chassis number" required error={e.chassisNo?.message} hint={mode === "edit" ? "Only change this to correct a wrong number" : undefined}>
          <Input {...register("chassisNo")} autoCapitalize="characters" />
        </Field>
        <Field label="Vehicle registration number" error={e.registrationNo?.message} hint="Leave blank if not registered yet">
          <Input {...register("registrationNo")} autoCapitalize="characters" />
        </Field>
        <Field label="Vehicle category" required error={e.category?.message}>
          <Select {...register("category")}>
            <option value="">Select</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Variant" error={e.variant?.message} hint="e.g. Box, Loader">
          <Input {...register("variant")} />
        </Field>
        <Field label="Make" error={e.make?.message}>
          <Input {...register("make")} />
        </Field>
        <Field label="Model" error={e.model?.message}>
          <Input {...register("model")} />
        </Field>
        <Field label="IoT make" error={e.iotMake?.message}>
          <Input {...register("iotMake")} />
        </Field>
        <Field label="IoT number" error={e.iotNumber?.message} hint="Device IMEI">
          <Input {...register("iotNumber")} inputMode="numeric" />
        </Field>
        <Field label="Fleet age" error={e.fleetAge?.message} hint="As written in the sheet">
          <Input {...register("fleetAge")} />
        </Field>

      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-3">
        <h3 className="col-span-full text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ownership and people</h3>
        <Field label="Owner" error={e.owner?.message}>
          <Input {...register("owner")} />
        </Field>
        <Field label="Client" error={e.client?.message} hint="Renting 3W vehicles always show Porter; Rental 2W keeps its client">
          <Input {...register("client")} />
        </Field>
        <Field label="Area manager" error={e.areaManager?.message}>
          <Input {...register("areaManager")} />
        </Field>
        <Field label="Area manager contact" error={e.areaManagerContact?.message}>
          <Input {...register("areaManagerContact")} />
        </Field>

      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-3">
        <h3 className="col-span-full text-xs font-semibold uppercase tracking-wide text-muted-foreground">Insurance and paperwork</h3>
        <Field label="Insurance expiry" error={e.insuranceExpiry?.message}>
          <Input type="date" {...register("insuranceExpiry")} />
        </Field>
        <Field label="Insurance note" error={e.insuranceNote?.message}>
          <Input {...register("insuranceNote")} />
        </Field>
        <Field label="Dispatch date" error={e.dispatchDate?.message}>
          <Input type="date" {...register("dispatchDate")} />
        </Field>
        <Field label="Invoice number" error={e.invoiceNumber?.message}>
          <Input {...register("invoiceNumber")} />
        </Field>
        <Field label="Invoice date" error={e.invoiceDate?.message}>
          <Input type="date" {...register("invoiceDate")} />
        </Field>
      </div>

      {mode === "create" ? (
        <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="City" required error={e.cityId?.message}>
            <Select {...register("cityId")}>
              <option value="">Select</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Hub" required error={e.hubId?.message}>
            <Select {...register("hubId")} disabled={!cityId}>
              <option value="">{cityId ? "Select" : "Select a city first"}</option>
              {cityHubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Business model" error={e.businessModel?.message}>
            <Select {...register("businessModel")}>
              <option value="">Not set</option>
              {BUSINESS_MODELS.map((b) => (
                <option key={b} value={b}>
                  {BUSINESS_MODEL_LABEL[b]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Deployment status" required error={e.deploymentStatus?.message}>
            <Select {...register("deploymentStatus")}>
              {DEPLOYMENT_STATUSES.map((d) => (
                <option key={d} value={d}>
                  {DEPLOYMENT_LABEL[d]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Vehicle condition" required error={e.condition?.message}>
            <Select {...register("condition")}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          Business model, deployment status, condition, city and hub are changed in the sections below, each with a reason.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-2">
        <h3 className="col-span-full text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notes</h3>
        <Field label="Sheet description" error={e.statusNote?.message}>
          <Textarea {...register("statusNote")} />
        </Field>
        <Field label="Other remark" error={e.otherRemark?.message}>
          <Textarea {...register("otherRemark")} />
        </Field>
        <Field label="Remark" error={e.remark?.message}>
          <Textarea {...register("remark")} />
        </Field>
        {mode === "edit" ? (
          <Field label="Why are you changing this? (optional)" hint="Saved in the audit log with your name">
            <Textarea name="changeNote" id="changeNote" />
          </Field>
        ) : null}
      </div>

      <FormMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" disabled={formState.isSubmitting}>
          {formState.isSubmitting ? "Saving..." : mode === "edit" ? "Save changes" : "Add vehicle"}
        </Button>
        <Link href={id ? `/vehicles/${id}` : "/vehicles"} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
