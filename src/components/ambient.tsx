"use client";

import { Building2, Check, Moon, Palette, Sun } from "lucide-react";
import * as React from "react";
import { AppCityBackground, cityEnabled, setCityEnabled } from "@/components/city-scene";
import { MODE_STORAGE_KEY, THEME_STORAGE_KEY } from "@/lib/theme";
import { cn } from "@/lib/utils";

// ---------- Theme ----------

export const THEMES = [
  { key: "teal", label: "Zenflo Teal", swatch: ["#2dd4bf", "#0f766e", "#6366f1"] },
  { key: "ocean", label: "Ocean", swatch: ["#38bdf8", "#0369a1", "#14b8a6"] },
  { key: "indigo", label: "Midnight", swatch: ["#818cf8", "#4338ca", "#ec4899"] },
  { key: "violet", label: "Aurora", swatch: ["#a78bfa", "#6d28d9", "#0ea5e9"] },
  { key: "sunset", label: "Sunset", swatch: ["#fb7185", "#be123c", "#f59e0b"] },
] as const;
type ThemeKey = (typeof THEMES)[number]["key"];

function applyTheme(key: ThemeKey) {
  const set = () => {
    document.documentElement.dataset.theme = key;
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  // The whole page cross-fades to the new colours where the browser supports it.
  if (doc.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(set);
  else set();
  try {
    localStorage.setItem(THEME_STORAGE_KEY, key);
  } catch {
    // Private mode: the theme still applies for this visit.
  }
}

export function ThemePicker() {
  const [open, setOpen] = React.useState(false);
  const [current, setCurrent] = React.useState<ThemeKey>("teal");
  const [city, setCity] = React.useState(true);
  const box = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const saved = document.documentElement.dataset.theme as ThemeKey | undefined;
    if (saved && THEMES.some((t) => t.key === saved)) setCurrent(saved);
    setCity(cityEnabled());
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Colour theme"
        title="Colour theme"
        className="group inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-sm shadow-elev-1 transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-elev-2"
      >
        <span className="relative flex h-5 w-5 items-center justify-center rounded-full bg-[conic-gradient(from_0deg,rgb(var(--accent-300)),rgb(var(--accent-700)),rgb(var(--accent-partner)),rgb(var(--accent-300)))] shadow-[inset_0_1px_2px_rgb(255_255_255/0.6)] transition-transform duration-500 group-hover:rotate-180">
          <Palette className="h-3 w-3 text-white drop-shadow" />
        </span>
        <span className="hidden md:inline">Theme</span>
      </button>

      {open ? (
        <div role="menu" className="absolute right-0 top-11 z-50 w-56 origin-top-right animate-rise rounded-xl border border-white/70 bg-white/95 p-2 shadow-elev-3 backdrop-blur">
          <p className="px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Colour theme</p>
          {THEMES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="menuitemradio"
              aria-checked={current === t.key}
              onClick={() => {
                setCurrent(t.key);
                applyTheme(t.key);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-slate-100",
                current === t.key && "bg-slate-50 font-medium",
              )}
            >
              <span
                className="h-6 w-6 shrink-0 rounded-full shadow-[inset_0_1px_2px_rgb(255_255_255/0.6),0_2px_6px_-2px_rgb(0_0_0/0.4)]"
                style={{ background: `conic-gradient(from 200deg, ${t.swatch[0]}, ${t.swatch[1]}, ${t.swatch[2]}, ${t.swatch[0]})` }}
              />
              <span className="flex-1">{t.label}</span>
              {current === t.key ? <Check className="h-4 w-4 text-teal-600" /> : null}
            </button>
          ))}
          <div className="my-1.5 border-t border-slate-100" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={city}
            onClick={() => {
              setCity(!city);
              setCityEnabled(!city);
            }}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-slate-100"
          >
            <Building2 className="h-5 w-5 shrink-0 text-slate-500" />
            <span className="flex-1">3D city background</span>
            <span className={cn("relative h-5 w-9 rounded-full transition-colors", city ? "bg-teal-600" : "bg-slate-300")}>
              <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", city ? "translate-x-[18px]" : "translate-x-0.5")} />
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ---------- Light / dark mode ----------

type Mode = "light" | "dark";

export function ModeToggle() {
  const [mode, setMode] = React.useState<Mode>("light");

  React.useEffect(() => {
    setMode(document.documentElement.dataset.mode === "dark" ? "dark" : "light");
  }, []);

  function flip() {
    const next: Mode = mode === "dark" ? "light" : "dark";
    setMode(next);
    const set = () => {
      document.documentElement.dataset.mode = next;
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(set);
    else set();
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // Private mode: applies for this visit only.
    }
  }

  const dark = mode === "dark";
  return (
    <button
      type="button"
      onClick={flip}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      className="group relative inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white shadow-elev-1 transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-elev-2"
    >
      <Sun className={cn("absolute h-4 w-4 text-amber-500 transition-all duration-500", dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100")} />
      <Moon className={cn("absolute h-4 w-4 text-indigo-300 transition-all duration-500", dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0")} />
    </button>
  );
}

// ---------- Living background ----------

// Wraps the right-hand content area. Adds the drifting lights, a light that
// follows the mouse, and lights up the card under the cursor. One pointer
// listener, at most one style write per animation frame, no React re-renders.
export function LivingArea({ className, children }: { className?: string; children: React.ReactNode }) {
  const light = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef(0);
  const spotCard = React.useRef<HTMLElement | null>(null);

  function clearSpot() {
    if (spotCard.current) spotCard.current.dataset.spot = "false";
    spotCard.current = null;
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse") return;
    const { clientX, clientY } = e;
    const target = e.target as Element;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const l = light.current;
      if (l) {
        l.style.setProperty("--cx", `${clientX}px`);
        l.style.setProperty("--cy", `${clientY}px`);
        l.dataset.on = "true";
      }
      const card = target.closest<HTMLElement>(".surface");
      if (card !== spotCard.current) clearSpot();
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${clientX - r.left}px`);
        card.style.setProperty("--my", `${clientY - r.top}px`);
        card.dataset.spot = "true";
        spotCard.current = card;
      }
    });
  }

  function onPointerLeave() {
    cancelAnimationFrame(frame.current);
    if (light.current) light.current.dataset.on = "false";
    clearSpot();
  }

  React.useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <div className={cn("relative", className)} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <AppCityBackground />
      <div aria-hidden className="aurora" />
      <div aria-hidden ref={light} className="cursor-light" />
      <div className="relative z-[1]">{children}</div>
    </div>
  );
}
