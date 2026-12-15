"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

// The Zenflo mark: an italic, sharp-cut "Z" with two flow lines, drawn on a
// 64 x 64 grid. One path, so every size renders it identically.
export const Z_PATH = "M16 10H56L52 19L28 45H48L44 54H8L12 45L36 19H12Z";
const FLOW_TOP = "M3 13.5H10M6 17H10.5";
const FLOW_BOTTOM = "M50.5 47H58M50 50.5H61";

type Track = "window" | "self" | "none";

function still() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// A solid 3D "Z" built from stacked SVG slices (real CSS 3D, no WebGL): it
// floats, turns to face the pointer, and spins when clicked. Pointer moves are
// written straight to CSS variables once per frame, so React never re-renders.
// Reduced-motion users get the still, solid mark.
export function ZenfloMark({
  size = 40,
  track = "window",
  orbit = false,
  float = true,
  maxTilt,
  className,
  label = "Zenflo",
}: {
  size?: number;
  /** What the mark looks toward: the pointer anywhere on the page, only over itself, or nothing. */
  track?: Track;
  /** Adds an orbiting ring and satellite (hero sizes). */
  orbit?: boolean;
  float?: boolean;
  maxTilt?: number;
  className?: string;
  label?: string;
}) {
  // Gradient ids must match between the server HTML and the browser. useId
  // can differ there (it caused a hydration mismatch), so the ids come from
  // the props instead. Two marks with the same props draw identical gradients,
  // so sharing an id between them is harmless.
  const uid = `${size}-${track}-${orbit ? 1 : 0}${float ? 1 : 0}`;
  const root = React.useRef<HTMLSpanElement>(null);
  const spinner = React.useRef<HTMLSpanElement>(null);
  const tilt = maxTilt ?? (size >= 80 ? 28 : 22);

  // Extrusion: thicker for big marks, sliced finely enough to read as solid.
  const depth = Math.max(4, Math.round(size * 0.17));
  const slices = Math.min(22, Math.max(5, Math.round(depth / 0.9)));
  const step = depth / slices;

  React.useEffect(() => {
    const el = root.current;
    if (!el || track === "none" || still() || window.matchMedia("(hover: none)").matches) return;
    let raf = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const target = track === "window" ? window : el;

    const move = (e: Event) => {
      const { clientX, clientY } = e as PointerEvent;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        // Distance scaled to the viewport (window) or to the mark (self).
        const sx = track === "window" ? window.innerWidth / 2 : r.width / 2;
        const sy = track === "window" ? window.innerHeight / 2 : r.height / 2;
        const dx = Math.max(-1, Math.min(1, (clientX - cx) / sx));
        const dy = Math.max(-1, Math.min(1, (clientY - cy) / sy));
        el.style.setProperty("--zf-ry", `${dx * tilt}deg`);
        el.style.setProperty("--zf-rx", `${-dy * tilt}deg`);
        el.style.setProperty("--zf-lx", `${50 + dx * 35}%`);
        el.style.setProperty("--zf-ly", `${50 + dy * 35}%`);
        el.dataset.live = "true";
      });
      clearTimeout(idle);
      idle = setTimeout(() => {
        el.dataset.live = "false";
        el.style.setProperty("--zf-rx", "0deg");
        el.style.setProperty("--zf-ry", "0deg");
      }, 4000);
    };
    const leave = () => {
      el.dataset.live = "false";
      el.style.setProperty("--zf-rx", "0deg");
      el.style.setProperty("--zf-ry", "0deg");
    };

    target.addEventListener("pointermove", move, { passive: true });
    if (track === "self") el.addEventListener("pointerleave", leave);
    else document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      target.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [track, tilt]);

  function spin(e: React.MouseEvent) {
    const s = spinner.current;
    if (!s || still() || !s.animate) return;
    // Inside links the click still navigates; the spin plays while it does.
    if (s.getAnimations().length) return;
    const dir = e.clientX < (s.getBoundingClientRect().left + s.offsetWidth / 2) ? -1 : 1;
    s.animate(
      [
        { transform: "rotateY(0deg) scale(1)" },
        { transform: `rotateY(${dir * 200}deg) scale(1.12)`, offset: 0.55 },
        { transform: `rotateY(${dir * 360}deg) scale(1)` },
      ],
      { duration: 1100, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }

  const face = `zf-face-${uid}`;
  const rear = `zf-rear-${uid}`;
  const gloss = `zf-gloss-${uid}`;
  const clip = `zf-clip-${uid}`;

  return (
    <span
      ref={root}
      role="img"
      aria-label={label}
      onClick={spin}
      data-float={float ? "true" : "false"}
      className={cn("zf", orbit && "zf-has-orbit", className)}
      style={{ "--zf-size": `${size}px` } as React.CSSProperties}
    >
      <span aria-hidden className="zf-halo" />
      {float ? <span aria-hidden className="zf-shadow" /> : null}
      {orbit ? (
        <span aria-hidden className="zf-orbit">
          <span className="zf-orbit-ring" />
          <span className="zf-orbit-sat" />
        </span>
      ) : null}
      <span aria-hidden className="zf-float">
        <span className="zf-tilt">
          <span ref={spinner} className="zf-spin">
            {/* Rear face, then the side slices from back to front. */}
            <svg viewBox="0 0 64 64" className="zf-slice" style={{ transform: `translateZ(${-depth}px)` }}>
              <defs>
                <linearGradient id={rear} x1="1" y1="0" x2="0" y2="1">
                  <stop offset="0" style={{ stopColor: "rgb(var(--accent-600))" }} />
                  <stop offset="1" style={{ stopColor: "rgb(var(--accent-partner))" }} />
                </linearGradient>
              </defs>
              <path d={Z_PATH} fill={`url(#${rear})`} />
            </svg>
            {Array.from({ length: slices - 1 }, (_, i) => {
              const k = slices - 1 - i; // distance from the front, in slices
              const shade = Math.round(30 + (k / slices) * 55); // darker further back
              return (
                <svg key={k} viewBox="0 0 64 64" className="zf-slice" style={{ transform: `translateZ(${-k * step}px)` }}>
                  <path d={Z_PATH} style={{ fill: `color-mix(in srgb, rgb(var(--accent-800)) ${100 - shade}%, #020617)` }} />
                </svg>
              );
            })}
            {/* Front face: gradient, light-following gloss, moving sheen, crisp edge. */}
            <svg viewBox="0 0 64 64" className="zf-slice zf-front">
              <defs>
                <linearGradient id={face} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" style={{ stopColor: "rgb(var(--accent-200))" }} />
                  <stop offset="0.45" style={{ stopColor: "rgb(var(--accent-400))" }} />
                  <stop offset="1" style={{ stopColor: "rgb(var(--accent-partner))" }} />
                </linearGradient>
                <linearGradient id={gloss} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
                  <stop offset="0.5" stopColor="#fff" stopOpacity="0.05" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </linearGradient>
                <clipPath id={clip}>
                  <path d={Z_PATH} />
                </clipPath>
              </defs>
              <path d={Z_PATH} fill={`url(#${face})`} />
              <g clipPath={`url(#${clip})`}>
                <rect x="0" y="0" width="64" height="30" fill={`url(#${gloss})`} />
                <rect className="zf-sheen" x="-30" y="-10" width="14" height="84" fill="#fff" opacity="0.45" />
              </g>
              <path d={Z_PATH} fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="0.9" strokeLinejoin="round" />
            </svg>
            {/* Flow lines hover slightly in front of the face. */}
            <svg viewBox="0 0 64 64" className="zf-slice zf-flow" style={{ transform: `translateZ(${depth * 0.6}px)` }}>
              <path d={FLOW_TOP} className="zf-flow-a" />
              <path d={FLOW_BOTTOM} className="zf-flow-b" />
            </svg>
          </span>
        </span>
      </span>
    </span>
  );
}
