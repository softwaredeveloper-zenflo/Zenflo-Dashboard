"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { createDriver, updateDriver } from "@/actions/drivers";
import { BUSINESS_MODELS, BUSINESS_MODEL_LABEL, CATEGORIES, CATEGORY_LABEL, DRIVER_STATUSES, DRIVER_STATUS_LABEL } from "@/lib/constants";
import { driverSchema, type DriverFormValues } from "@/lib/validation";
import { FormMessage, toFormData, useActionSubmit } from "./action-form";
import { Button, buttonVariants } from "./ui/button";
import { Field, Input, Select, Textarea } from "./ui/form";

export function DriverForm({
  mode,
  id,
  defaults,
  cities,
  hubs,
}: {
  mode: "create" | "edit";
  id?: string;
  defaults: DriverFormValues;
  cities: { id: string; name: string }[];
  hubs: { id: string; cityId: string; name: string }[];
}) {
  const { register, handleSubmit, watch, formState } = useForm<DriverFormValues>({
    resolver: zodResolver(driverSchema),
    defaultValues: defaults,
  });
  const e = formState.errors;
  const { result, submit } = useActionSubmit(mode === "edit" ? updateDriver : createDriver);
  const cityId = watch("cityId");
  const cityHubs = hubs.filter((h) => h.cityId === cityId);

  return (
    <form onSubmit={handleSubmit((values) => submit(toFormData(values, id ? { id } : undefined)))} className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Driver ID" required error={e.driverCode?.message}>
          <Input {...register("driverCode")} autoCapitalize="characters" />
        </Field>
        <Field label="Driver name" required error={e.name?.message}>
          <Input {...register("name")} />
        </Field>
        <Field label="Contact number" required error={e.phone?.message}>
          <Input {...register("phone")} inputMode="tel" />
        </Field>
        <Field label="Vehicle category eligibility" required error={e.category?.message}>
          <Select {...register("category")}>
            <option value="">Select</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="City" error={e.cityId?.message}>
          <Select {...register("cityId")}>
            <option value="">Not set</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Hub" error={e.hubId?.message}>
          <Select {...register("hubId")} disabled={!cityId}>
            <option value="">{cityId ? "Not set" : "Select a city first"}</option>
            {cityHubs.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Driving licence number" error={e.licenceNo?.message}>
          <Input {...register("licenceNo")} />
        </Field>
        <Field label="Licence expiry" error={e.licenceExpiry?.message}>
          <Input type="date" {...register("licenceExpiry")} />
        </Field>
        <Field label="Business model" error={e.businessModel?.message} hint="Renting drivers count in “Total Drivers - on Renting”">
          <Select {...register("businessModel")}>
            <option value="">Not set</option>
            {BUSINESS_MODELS.map((b) => (
              <option key={b} value={b}>
                {BUSINESS_MODEL_LABEL[b]}
              </option>
            ))}
          </Select>
        </Field>
        {mode === "create" ? (
          <Field label="Driver status" required error={e.status?.message}>
            <Select {...register("status")}>
              {DRIVER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {DRIVER_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      <Field label="Notes" error={e.notes?.message}>
        <Textarea {...register("notes")} />
      </Field>
      {mode === "edit" ? (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">Active / Inactive status is changed from the driver page with a reason.</p>
      ) : null}

      <FormMessage result={result} />
      <div className="flex gap-2">
        <Button type="submit" disabled={formState.isSubmitting}>
          {formState.isSubmitting ? "Saving..." : mode === "edit" ? "Save changes" : "Add driver"}
        </Button>
        <Link href={id ? `/drivers/${id}` : "/drivers"} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
