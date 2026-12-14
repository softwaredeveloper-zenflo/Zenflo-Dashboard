"use client";

import * as React from "react";

// "IoT number" search for 2-Wheelers. It appears as soon as Category is set to
// 2-Wheeler in the same filter form (no need to press Apply first) and hides
// again for other categories, so its value is not sent when hidden.
export function IotFilter({ value, category }: { value: string; category: string }) {
  const ref = React.useRef<HTMLLabelElement>(null);
  const [show, setShow] = React.useState(category === "2w" || Boolean(value));

  React.useEffect(() => {
    const select = ref.current?.closest("form")?.querySelector<HTMLSelectElement>('select[name="category"]');
    if (!select) return;
    const sync = () => {
      const on = select.value === "2w";
      setShow(on);
      // Put the cursor in the box when it appears.
      if (on) requestAnimationFrame(() => ref.current?.querySelector("input")?.focus());
    };
    select.addEventListener("change", sync);
    return () => select.removeEventListener("change", sync);
  }, []);

  return (
    <label ref={ref} hidden={!show} className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      IoT number
      <input
        name="iot"
        defaultValue={value}
        disabled={!show}
        inputMode="numeric"
        placeholder="IMEI, full or part"
        className="h-9 w-48 rounded-md border border-border bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  );
}
