import type * as React from "react";

// Shared colour tones for every 3D piece. `hex` is the front-face colour,
// used for legend swatches so the key always matches the block.
export const TONES = {
  teal: "#0d9488",
  red: "#ef4444",
  amber: "#d97706",
  indigo: "#6366f1",
  sky: "#0284c7",
  violet: "#7c3aed",
  emerald: "#059669",
  slate: "#64748b",
} as const;
export type Tone = keyof typeof TONES;

// A box: top + four sides. The sides stand up from the floor with 90° turns,
// so it looks right from any angle. `children` is painted on the top face.
export function Prism({ tone, h, z = 0, children }: { tone: Tone; h: number; z?: number; children?: React.ReactNode }) {
  if (h <= 0) return null;
  return (
    <span className={`sky-prism sky-${tone}`} style={{ ["--h" as string]: `${h}px`, ["--z" as string]: `${z}px` }}>
      <span className="f-n" />
      <span className="f-s" />
      <span className="f-w" />
      <span className="f-e" />
      <span className="f-top">{children}</span>
    </span>
  );
}

export function Swatch({ tone }: { tone: Tone }) {
  return <i className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: TONES[tone] }} />;
}

// Short Indian-style figures for tight spaces: 7,04,634 -> 7.0L, 1,25,00,000 -> 1.3Cr.
export function compact(n: number, money = false): string {
  const sign = money ? "₹" : "";
  const a = Math.abs(n);
  if (a >= 1e7) return `${sign}${(n / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${sign}${(n / 1e5).toFixed(1)}L`;
  if (a >= 1e4) return `${sign}${(n / 1e3).toFixed(0)}k`;
  return `${sign}${Math.round(n).toLocaleString("en-IN")}`;
}
