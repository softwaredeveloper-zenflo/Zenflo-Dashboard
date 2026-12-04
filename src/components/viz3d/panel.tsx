import type * as React from "react";
import { cn } from "@/lib/utils";

// The dark 3D stage each module shows its numbers on.
export function DeckPanel({ eyebrow, title, hint, children, className }: { eyebrow: string; title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn("deck deck-sm mt-6", className)}>
      <div className="deck-grid" aria-hidden />
      <div className="deck-glow" aria-hidden />
      <div className="relative z-[1] p-5">
        <div className="mb-1 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              {eyebrow}
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-white">{title}</h2>
          </div>
          {hint ? <p className="text-xs text-slate-400">{hint}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

// Placeholder while a panel's numbers load (the list below never waits for it).
export function DeckPanelSkeleton({ height = 260 }: { height?: number }) {
  return <div className="deck deck-sm mt-6 animate-pulse" style={{ height }} aria-hidden />;
}
