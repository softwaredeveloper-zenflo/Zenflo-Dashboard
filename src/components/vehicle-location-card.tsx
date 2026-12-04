"use client";

import * as React from "react";
import { correctVehicleLocation } from "@/actions/vehicles";
import { ActionForm, SubmitButton } from "./action-form";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Field, Input, Select } from "./ui/form";

// Correct a vehicle's city / hub when the record is wrong. A real move of the
// vehicle should still be a Vehicle Movement request.
export function VehicleLocationCard({
  vehicleId,
  cityId,
  hubId,
  cities,
  hubs,
}: {
  vehicleId: string;
  cityId: string | null;
  hubId: string | null;
  cities: { id: string; name: string }[];
  hubs: { id: string; cityId: string; name: string }[];
}) {
  const [city, setCity] = React.useState(cityId ?? "");
  const cityHubs = hubs.filter((h) => h.cityId === city);
  return (
    <Card id="location" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Correct city and hub</CardTitle>
        <p className="text-sm text-muted-foreground">
          Use this only when the record shows the wrong place. If the vehicle is actually being moved, raise a Vehicle Movement request instead. The change is saved to the status history with your
          reason.
        </p>
      </CardHeader>
      <CardContent>
        <ActionForm action={correctVehicleLocation} confirm="Correct this vehicle's city and hub?" className="space-y-4">
          <input type="hidden" name="vehicleId" value={vehicleId} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="City" required>
              <Select name="cityId" value={city} onChange={(e) => setCity(e.target.value)} required>
                <option value="">Select</option>
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Hub" required>
              <Select name="hubId" key={city} defaultValue={city === cityId ? hubId ?? "" : ""} required disabled={!city}>
                <option value="">{city ? "Select" : "Select a city first"}</option>
                {cityHubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Reason" required>
            <Input name="reason" required placeholder="e.g. Sheet had the wrong hub" />
          </Field>
          <SubmitButton>Save location</SubmitButton>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
