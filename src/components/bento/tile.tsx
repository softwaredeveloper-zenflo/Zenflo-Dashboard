import type { LucideIcon } from "lucide-react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Tilt } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

// One tile of the dashboard's bento grid: tilts in 3D under the mouse, with an
// icon chip, a title, an optional "open" link in the corner, and free content.
export function Tile({
  title,
  icon: Icon,
  tone = "teal",
  href,
  hrefLabel = "Open",
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  tone?: "teal" | "indigo" | "amber" | "red" | "violet" | "sky" | "slate";
  href?: string;
  hrefLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tilt className={cn("bento-tile group", `bento-${tone}`, className)}>
      <div className="preserve-3d flex h-full flex-col p-4">
        <div className="depth-1 mb-2.5 flex items-center gap-2.5">
          <span className="bento-icon">
            <Icon className="h-4 w-4" aria-hidden />
          </span>
          <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
          {href ? (
            <Link
              href={href}
              className="ml-auto inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground opacity-70 transition hover:bg-slate-100 hover:text-slate-900 group-hover:opacity-100"
            >
              {hrefLabel}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          ) : null}
        </div>
        <div className="preserve-3d flex flex-1 flex-col">{children}</div>
      </div>
    </Tilt>
  );
}

// Big number with a small caption.
export function Figure({ value, label, href, size = "md", tone }: { value: string; label: string; href?: string; size?: "xl" | "lg" | "md"; tone?: string }) {
  const body = (
    <>
      <span className={cn("block font-semibold tabular-nums tracking-tight text-slate-900", size === "xl" ? "text-5xl" : size === "lg" ? "text-3xl" : "text-2xl", tone)}>{value}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{label}</span>
    </>
  );
  return href ? (
    <Link href={href} className="depth-2 block rounded-md transition hover:-translate-y-0.5 hover:opacity-90">
      {body}
    </Link>
  ) : (
    <div className="depth-2">{body}</div>
  );
}

export type Segment = { label: string; value: number; color: string; href?: string };

// Horizontal part-to-whole bar with 2px gaps, plus a legend that names every
// part with its count and share (identity never by colour alone).
export function SplitBar({ parts, height = "h-3" }: { parts: Segment[]; height?: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <div className={cn("flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-100", height)}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <div key={p.label} className="bento-grow h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / Math.max(1, total)) * 100}%`, background: p.color }} title={`${p.label}: ${p.value.toLocaleString("en-IN")}`} />
          ))}
      </div>
      <ul className="mt-3 grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-3">
        {parts.map((p) => {
          const pct = total ? Math.round((p.value / total) * 100) : 0;
          const inner = (
            <>
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
              <span className="text-slate-600">{p.label}</span>
              <span className="ml-auto font-semibold tabular-nums text-slate-900">{p.value.toLocaleString("en-IN")}</span>
              <span className="w-8 text-right tabular-nums text-muted-foreground">{pct}%</span>
            </>
          );
          return (
            <li key={p.label}>
              {p.href ? (
                <Link href={p.href} className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-slate-100">
                  {inner}
                </Link>
              ) : (
                <span className="flex items-center gap-1.5 px-1 py-0.5">{inner}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Two-part ring (e.g. Renting vs Leasing) with the first part's share in the middle.
export function Donut({ a, b, center, sub }: { a: Segment; b: Segment; center?: string; sub?: string }) {
  const total = a.value + b.value;
  const pa = total ? a.value / total : 0;
  const R = 15.915; // circumference 100
  const gap = total && a.value && b.value ? 1.2 : 0;
  return (
    <div className="relative h-24 w-24 shrink-0">
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" role="img" aria-label={`${a.label} ${a.value}, ${b.label} ${b.value}`}>
        <circle cx="18" cy="18" r={R} fill="none" stroke="rgb(241 245 249)" strokeWidth="4" />
        {total ? (
          <>
            <circle className="bento-ring" cx="18" cy="18" r={R} fill="none" stroke={a.color} strokeWidth="4" strokeLinecap="butt" strokeDasharray={`${Math.max(0, pa * 100 - gap)} ${100 - pa * 100 + gap}`} />
            <circle className="bento-ring" cx="18" cy="18" r={R} fill="none" stroke={b.color} strokeWidth="4" strokeDasharray={`${Math.max(0, (1 - pa) * 100 - gap)} ${pa * 100 + gap}`} strokeDashoffset={-pa * 100} />
          </>
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-base font-semibold tabular-nums text-slate-900">{center ?? `${Math.round(pa * 100)}%`}</span>
        {sub ? <span className="text-[10px] leading-tight text-muted-foreground">{sub}</span> : null}
      </div>
    </div>
  );
}

// Legend row used beside a Donut.
export function LegendRow({ seg }: { seg: Segment }) {
  const inner = (
    <>
      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: seg.color }} />
      <span className="text-sm text-slate-600">{seg.label}</span>
      <span className="ml-auto text-sm font-semibold tabular-nums text-slate-900">{seg.value.toLocaleString("en-IN")}</span>
    </>
  );
  return seg.href ? (
    <Link href={seg.href} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-100">
      {inner}
    </Link>
  ) : (
    <div className="flex items-center gap-2 px-1.5 py-1">{inner}</div>
  );
}
