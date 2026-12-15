"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { createPortal } from "react-dom";
import { CountUp, Tilt } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

// display: shown instead of the plain number (e.g. a rupee amount); value
// still drives the bar and percentage.
export type Breakdown = {
  label: string;
  value: number;
  href?: string;
  barClass: string;
  display?: string;
  note?: string;
  // Optional part of value (e.g. the approved share of a month's expenses),
  // drawn inside the bar from its left end.
  part?: number;
  partClass?: string;
};

// Dashboard summary card. A card with a breakdown is a button: clicking it
// opens a floating dropdown with one bar per category (e.g. Deployed ->
// Renting, Leasing). The dropdown overlays the page instead of growing the
// card, so the other cards in the row keep their size. Closes on Escape or a
// click outside.
export function StatCard({
  title,
  total,
  href,
  accent,
  breakdown,
  note,
  display,
  breakdownHint,
}: {
  title: string;
  total: number;
  href?: string;
  accent: string;
  breakdown?: Breakdown[];
  note?: string;
  // Shown in place of the formatted total, e.g. a percentage.
  display?: string;
  // Replaces "Click to see A and B" on cards with many breakdown rows.
  breakdownHint?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const expandable = !!breakdown?.length;
  const wrap = React.useRef<HTMLDivElement>(null);
  const drop = React.useRef<HTMLDivElement>(null);
  // Where the dropdown sits on screen. It is rendered into <body> (a portal)
  // so the 3D cards around it, each its own layer, can never paint over it.
  const [pos, setPos] = React.useState<{
    left: number;
    top: number;
    width: number;
    maxH: number;
  } | null>(null);

  React.useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      const top = r.bottom + 8;
      setPos({
        left: r.left,
        top,
        width: Math.max(r.width, 256),
        maxH: Math.max(180, Math.min(512, window.innerHeight - top - 16)),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !drop.current?.contains(t))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const head = (
    <div className="preserve-3d flex items-start justify-between gap-3">
      <div className="preserve-3d">
        <p className="depth-1 text-sm font-medium text-muted-foreground">
          {title}
        </p>
        <p className="depth-2 mt-1 text-3xl font-semibold tabular-nums tracking-tight text-slate-900">
          {display ?? <CountUp value={total} />}
        </p>
      </div>
      {expandable ? (
        <ChevronDown
          className={cn(
            "mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      ) : null}
    </div>
  );

  return (
    <div ref={wrap} className="relative">
      <Tilt
        className={cn(
          "surface h-full border-t-4 hover:shadow-elev-3",
          accent,
          open && "shadow-elev-3",
        )}
      >
        {expandable ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            // Only while open: the dropdown exists only then, and leaving it out
            // of the server HTML keeps useId out of hydration (it mismatched).
            aria-controls={open ? id : undefined}
            className="preserve-3d block h-full w-full rounded-lg p-5 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {head}
            <p className="mt-2 text-xs text-muted-foreground">
              {open
                ? "Hide breakdown"
                : (breakdownHint ??
                  `Click to see ${breakdown!.map((b) => b.label).join(" and ")}`)}
            </p>
          </button>
        ) : href ? (
          <Link
            href={href}
            className="preserve-3d block h-full rounded-lg p-5 hover:bg-muted/40"
          >
            {head}
            {note ? (
              <p className="mt-2 text-xs text-muted-foreground">{note}</p>
            ) : null}
          </Link>
        ) : (
          <div className="preserve-3d p-5">
            {head}
            {note ? (
              <p className="mt-2 text-xs text-muted-foreground">{note}</p>
            ) : null}
          </div>
        )}
      </Tilt>

      {expandable && open && pos
        ? createPortal(
            <div
              ref={drop}
              id={id}
              style={{
                left: pos.left,
                top: pos.top,
                width: pos.width,
                maxHeight: pos.maxH,
              }}
              className="fixed z-[60] animate-rise space-y-2 overflow-y-auto rounded-lg border border-border bg-slate-50 p-3 shadow-elev-3"
            >
              {breakdown!.map((b) => {
                const pct = total > 0 ? Math.round((b.value / total) * 100) : 0;
                const row = (
                  <div className="rounded-md border border-white bg-white p-3 shadow-elev-1 transition-transform duration-200 hover:-translate-y-0.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">{b.label}</span>
                      <span className="text-lg font-semibold tabular-nums">
                        {b.display ?? b.value.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 shadow-inner">
                      <div
                        className={cn(
                          "h-2 origin-left animate-grow overflow-hidden rounded-full",
                          b.barClass,
                        )}
                        style={{ width: `${pct}%` }}
                      >
                        {b.part !== undefined && b.value > 0 ? (
                          <div
                            className={cn("h-2", b.partClass ?? "bg-emerald-600")}
                            style={{ width: `${Math.min(100, (b.part / b.value) * 100)}%` }}
                          />
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {pct}% of {title.toLowerCase()}
                      {b.note ? ` · ${b.note}` : ""}
                    </p>
                  </div>
                );
                return b.href ? (
                  <Link
                    key={b.label}
                    href={b.href}
                    className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {row}
                  </Link>
                ) : (
                  <div key={b.label}>{row}</div>
                );
              })}
              {note ? (
                <p className="text-xs text-muted-foreground">{note}</p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
