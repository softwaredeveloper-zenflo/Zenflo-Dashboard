import { cn } from "@/lib/utils";

type RingTone = "teal" | "amber" | "indigo" | "sky" | "violet" | "emerald";

// A thick 3D ring showing one share. The thickness is 10 stacked copies of
// the ring, each 1.7px higher and brighter than the one below, so it reads as
// a solid extruded ring. It fills once on load and turns slowly. Pure CSS.
export function Ring3D({ percent, label, sub, tone = "teal", small }: { percent: number; label: string; sub?: string; tone?: RingTone; small?: boolean }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className={cn("ring-scene", `ring-${tone}`)} role="img" aria-label={`${label}: ${p}%${sub ? `, ${sub}` : ""}`}>
      <div className={cn("ring-box", small && "ring-sm")} aria-hidden>
        <div className="ring-body" style={{ ["--target" as string]: `${p}%` }}>
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className="ring-layer" style={{ ["--l" as string]: i }} />
          ))}
        </div>
      </div>
      <div className="flex flex-col" aria-hidden>
        <span className={cn("font-bold tabular-nums tracking-tight text-white", small ? "text-3xl" : "text-4xl")}>{p}%</span>
        <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--r1)" }}>
          {label}
        </span>
        {sub ? <span className="mt-0.5 text-xs text-slate-400">{sub}</span> : null}
      </div>
    </div>
  );
}
