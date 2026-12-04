"use client";

import Link from "next/link";
import * as React from "react";
import { Prism, Swatch, compact, type Tone } from "./prism";

// A 3D skyline built with CSS 3D (no WebGL, no library): one tower per item,
// height = its total, split into stacked series (parts of that total). Drag to
// orbit, hover or focus a tower for its numbers, click to open its list. Only
// `transform` changes while dragging, so React does not re-render.

export type SkylineItem = {
  key: string;
  label: string;
  href?: string;
  values: number[];
};
export type SkylineSeries = { label: string; tone: Tone };

const SIZE = 46; // tower footprint (px)
const CELL = 100; // spacing across
const ROW = 132; // spacing between rows (room for the names)
const VIEW = { tilt: 58, spin: -34 };

export function Skyline3D({
  items,
  series,
  money = false,
  cols = 5,
  maxHeight = 190,
  compactView = false,
  scale = 1,
}: {
  items: SkylineItem[];
  series: SkylineSeries[];
  money?: boolean;
  cols?: number;
  maxHeight?: number;
  compactView?: boolean;
  scale?: number; // shrink wide grids (e.g. 7 columns) to fit the panel
}) {
  const world = React.useRef<HTMLDivElement>(null);
  const view = React.useRef({ ...VIEW });
  const drag = React.useRef<{
    x: number;
    y: number;
    spin: number;
    tilt: number;
    moved: boolean;
  } | null>(null);
  const frame = React.useRef(0);
  const [hover, setHover] = React.useState<number | null>(null);

  const fmt = (n: number) =>
    money
      ? `₹${Math.round(n).toLocaleString("en-IN")}`
      : n.toLocaleString("en-IN");
  const totals = items.map((it) => it.values.reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  const rows = Math.ceil(items.length / cols);
  const width = Math.min(items.length, cols) * CELL;
  const depth = rows * ROW;

  const apply = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      world.current?.style.setProperty("--spin", `${view.current.spin}deg`);
      world.current?.style.setProperty("--tilt", `${view.current.tilt}deg`);
    });
  };
  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      spin: view.current.spin,
      tilt: view.current.tilt,
      moved: false,
    };
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) {
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      world.current?.setAttribute("data-dragging", "true");
    }
    view.current.spin = d.spin + dx * 0.35;
    view.current.tilt = Math.max(28, Math.min(74, d.tilt - dy * 0.25));
    apply();
  }
  function onPointerUp() {
    world.current?.removeAttribute("data-dragging");
    // Keep "moved" until the click that follows, so a drag never opens a list.
    setTimeout(() => (drag.current = null), 0);
  }
  function reset() {
    view.current = { ...VIEW };
    apply();
  }
  React.useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const hi = hover !== null ? items[hover] : null;
  const hiTotal = hover !== null ? totals[hover] : 0;

  return (
    <div className="relative select-none">
      <div
        className="sky-stage"
        style={compactView ? { height: 360 } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={reset}
        title="Drag to rotate · double-click to reset"
      >
        <div
          style={
            scale !== 1
              ? { transform: `scale(${scale})`, transformOrigin: "50% 0" }
              : undefined
          }
        >
          <div
            className="sky-fit"
            style={compactView ? { paddingTop: 120 } : undefined}
          >
            <div
              ref={world}
              className="sky-world"
              style={{
                width,
                height: depth,
                ["--spin" as string]: `${VIEW.spin}deg`,
                ["--tilt" as string]: `${VIEW.tilt}deg`,
              }}
            >
              <div className="sky-floor" />
              {items.map((it, i) => {
                const x = (i % cols) * CELL + (CELL - SIZE) / 2;
                const y = Math.floor(i / cols) * ROW + (ROW - SIZE) / 2 - 14;
                let z = 0;
                const blocks = it.values.map((v, s) => {
                  const h = v ? Math.max(4, (v / max) * maxHeight) : 0;
                  const block = (
                    <Prism key={s} tone={series[s].tone} h={h} z={z} />
                  );
                  z += h;
                  return block;
                });
                const aria = `${it.label}: ${series.map((s, k) => `${s.label} ${fmt(it.values[k] ?? 0)}`).join(", ")}.${it.href ? " Open the list." : ""}`;
                const common = {
                  className: "sky-tower",
                  "data-hover": hover === i ? "true" : undefined,
                  style: {
                    left: x,
                    top: y,
                    width: SIZE,
                    height: SIZE,
                    ["--i" as string]: i,
                  },
                  onPointerEnter: () => setHover(i),
                  onPointerLeave: () =>
                    setHover((h: number | null) => (h === i ? null : h)),
                  onFocus: () => setHover(i),
                  onBlur: () => setHover(null),
                  "aria-label": aria,
                };
                const inner = (
                  <>
                    <span className="sky-shadow" />
                    <span className="sky-body">{blocks}</span>
                    <span className="sky-label">{it.label}</span>
                  </>
                );
                return it.href ? (
                  <Link
                    key={it.key}
                    href={it.href}
                    {...common}
                    onClick={(e) => {
                      if (drag.current?.moved) e.preventDefault();
                    }}
                  >
                    {inner}
                  </Link>
                ) : (
                  <span key={it.key} tabIndex={0} {...common}>
                    {inner}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Readout: plain HTML above the scene, never rotated, always readable. */}
      <div className="pointer-events-none absolute right-3 top-3 min-w-[11rem] rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 shadow-lg backdrop-blur-md">
        {hi ? (
          <>
            <p className="text-sm font-semibold text-white">{hi.label}</p>
            {series.map((s, k) => (
              <p key={s.label} className="mt-0.5 flex justify-between gap-4">
                <span className="flex items-center gap-1.5">
                  <Swatch tone={s.tone} /> {s.label}
                </span>
                <b className="tabular-nums text-white">
                  {fmt(hi.values[k] ?? 0)}
                </b>
              </p>
            ))}
            {series.length > 1 ? (
              <p className="mt-1 flex justify-between gap-4 border-t border-white/10 pt-1 text-slate-400">
                <span>Total</span>
                <b className="tabular-nums text-slate-200">{fmt(hiTotal)}</b>
              </p>
            ) : null}
            {hi.href ? (
              <p className="mt-0.5 text-slate-500">Click to open</p>
            ) : null}
          </>
        ) : (
          <p className="text-slate-400">
            Hover a tower for its numbers. Drag to rotate.
          </p>
        )}
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          {series.map((s, k) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <Swatch tone={s.tone} /> {s.label}
              {k > 0 && series.length > 1 ? (
                <span className="text-slate-500">(stacked)</span>
              ) : null}
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={reset}
          className="rounded px-1.5 py-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          Reset view
        </button>
      </div>

      <details className="mt-2 text-xs text-slate-300">
        <summary className="cursor-pointer text-slate-400 hover:text-white">
          Show as a table
        </summary>
        <table className="mt-2 w-full">
          <thead className="text-left text-slate-400">
            <tr>
              <th className="py-1 font-medium">Name</th>
              {series.map((s) => (
                <th key={s.label} className="py-1 text-right font-medium">
                  {s.label}
                </th>
              ))}
              {series.length > 1 ? (
                <th className="py-1 text-right font-medium">Total</th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.key} className="border-t border-white/10">
                <td className="py-1">{it.label}</td>
                {series.map((s, k) => (
                  <td key={s.label} className="py-1 text-right tabular-nums">
                    {money
                      ? compact(it.values[k] ?? 0, true)
                      : (it.values[k] ?? 0).toLocaleString("en-IN")}
                  </td>
                ))}
                {series.length > 1 ? (
                  <td className="py-1 text-right tabular-nums">
                    {money
                      ? compact(totals[i], true)
                      : totals[i].toLocaleString("en-IN")}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
