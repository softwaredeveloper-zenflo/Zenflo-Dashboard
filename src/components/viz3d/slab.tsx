import Link from "next/link";
import { Prism, Swatch, type Tone } from "./prism";

export type SlabPart = { label: string; value: number; display?: string; href?: string; tone: Tone };

// One long 3D bar split into parts (parts of a whole, e.g. the fleet by status).
// Each part's length is its share; hover lifts it; click opens its list.
// Every part is named in the key below, so colour is never the only cue.
export function Slab3D({ parts, unit }: { parts: SlabPart[]; unit?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div className="slab-stage" aria-hidden>
        <div className="slab-world">
          {shown.map((p, i) => {
            const body = (
              <span className="sky-body" style={{ ["--i" as string]: i }}>
                <Prism tone={p.tone} h={26} />
              </span>
            );
            const style = { flexGrow: p.value, flexBasis: 0 };
            return p.href ? (
              <Link key={p.label} href={p.href} className="slab-seg" style={style} tabIndex={-1} title={`${p.label}: ${p.display ?? p.value.toLocaleString("en-IN")}`}>
                {body}
              </Link>
            ) : (
              <span key={p.label} className="slab-seg" style={style}>
                {body}
              </span>
            );
          })}
        </div>
      </div>
      <ul className="-mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3 lg:grid-cols-5">
        {parts.map((p) => {
          const pct = total ? Math.round((p.value / total) * 100) : 0;
          const inner = (
            <>
              <span className="flex items-center gap-1.5 text-slate-300">
                <Swatch tone={p.tone} /> <span className="truncate">{p.label}</span>
              </span>
              <span className="pl-4 font-semibold tabular-nums text-white">
                {p.display ?? p.value.toLocaleString("en-IN")}
                <span className="ml-1.5 text-xs font-normal text-slate-400">
                  {pct}%{unit ? ` ${unit}` : ""}
                </span>
              </span>
            </>
          );
          return (
            <li key={p.label}>
              {p.href ? (
                <Link href={p.href} className="flex flex-col rounded-md px-1 py-0.5 hover:bg-white/5">
                  {inner}
                </Link>
              ) : (
                <div className="flex flex-col px-1 py-0.5">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
