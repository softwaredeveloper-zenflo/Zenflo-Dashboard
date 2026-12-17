"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

function prefersStill() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Static card wrapper. It used to tilt in 3D under the mouse; that motion was
// removed on request, so cards stay still on hover.
export function Tilt({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("relative", className)} {...props}>
      {children}
    </div>
  );
}

// Number that counts up from 0 when it first appears. The server renders the
// final value (correct with JavaScript off, and no layout shift); the count
// writes text directly to the element, without re-rendering.
export function CountUp({ value, duration = 700 }: { value: number; duration?: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const format = (n: number) => Math.round(n).toLocaleString("en-IN");

  React.useEffect(() => {
    const el = ref.current;
    if (!el || prefersStill() || value === 0) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(value * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = format(value);
    };
  }, [value, duration]);

  return <span ref={ref}>{format(value)}</span>;
}
