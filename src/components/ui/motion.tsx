"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const MAX_TILT = 8; // degrees: enough to read as 3D, not enough to blur text

function prefersStill() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Card that tilts toward the pointer with a moving light glare. Pointer moves
// are coalesced to one style write per animation frame and go straight to CSS
// variables, so React never re-renders while the mouse moves. Touch screens
// and reduced-motion users get a flat card.
export function Tilt({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const ref = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef(0);

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || prefersStill()) return;
    const el = ref.current;
    if (!el) return;
    const { clientX, clientY } = e;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      const px = (clientX - r.left) / r.width; // 0..1
      const py = (clientY - r.top) / r.height;
      el.style.setProperty("--ry", `${(px - 0.5) * 2 * MAX_TILT}deg`);
      el.style.setProperty("--rx", `${(0.5 - py) * 2 * MAX_TILT}deg`);
      el.style.setProperty("--gx", `${px * 100}%`);
      el.style.setProperty("--gy", `${py * 100}%`);
      el.dataset.active = "true";
    });
  }

  function onPointerLeave() {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.dataset.active = "false";
  }

  React.useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <div ref={ref} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} className={cn("tilt relative", className)} {...props}>
      {children}
      <span aria-hidden className="tilt-sheen" />
      <span aria-hidden className="tilt-glare" />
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
