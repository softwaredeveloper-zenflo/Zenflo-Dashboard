"use client";

import * as React from "react";

export type SparkSeries = { name: string; color: string; values: number[] };

// Small multi-series line chart for a dashboard tile. Hovering (or moving a
// finger across) shows a crosshair and a readout of every series for that
// day. Lines keep a 2px stroke at any width (non-scaling stroke).
export function Sparkline({
  series,
  labels,
  money = false,
  height = 72,
  area = true,
}: {
  series: SparkSeries[];
  labels: string[];
  // Show values as ₹ amounts. (A boolean, not a function: this component is
  // rendered from server components, which cannot pass functions.)
  money?: boolean;
  height?: number;
  area?: boolean;
}) {
  const format = (v: number) => (money ? `₹${Math.round(v).toLocaleString("en-IN")}` : v.toLocaleString("en-IN"));
  const [hover, setHover] = React.useState<number | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const W = 100;
  const H = 40;
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => H - 2 - (v / max) * (H - 6);

  function onMove(e: React.PointerEvent) {
    const r = ref.current?.getBoundingClientRect();
    if (!r || n === 0) return;
    const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  }

  const i = hover ?? n - 1;
  return (
    <div className="relative select-none" style={{ height }}>
      <div ref={ref} className="absolute inset-0 cursor-crosshair touch-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)} onPointerDown={onMove}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" role="img" aria-label={`${series.map((s) => s.name).join(" and ")}, last ${n} days`}>
          <line x1={0} x2={W} y1={H - 2} y2={H - 2} stroke="rgb(226 232 240)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {series.map((s, si) => {
            const pts = s.values.map((v, k) => `${x(k)},${y(v)}`).join(" ");
            return (
              <g key={s.name}>
                {area && si === 0 ? <polygon points={`0,${H - 2} ${pts} ${W},${H - 2}`} fill={s.color} opacity={0.1} /> : null}
                <polyline points={pts} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            );
          })}
          {hover !== null ? <line x1={x(i)} x2={x(i)} y1={0} y2={H - 2} stroke="rgb(148 163 184)" strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {/* Dots as HTML so they stay round when the SVG stretches. */}
        {series.map((s) => (
          <span
            key={s.name}
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
            style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(s.values[i] ?? 0) / H) * 100}%`, background: s.color }}
          />
        ))}
      </div>
      <div
        className="pointer-events-none absolute -top-1 z-10 -translate-y-full whitespace-nowrap rounded-md border border-border bg-white/95 px-2 py-1 text-[11px] shadow-elev-2 backdrop-blur transition-opacity"
        style={{ left: `${Math.min(80, Math.max(20, (x(i) / W) * 100))}%`, transform: "translate(-50%, -100%)", opacity: hover === null ? 0 : 1 }}
      >
        <p className="font-medium text-slate-900">{labels[i]}</p>
        {series.map((s) => (
          <p key={s.name} className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.name}: <span className="font-semibold tabular-nums text-slate-900">{format(s.values[i] ?? 0)}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
