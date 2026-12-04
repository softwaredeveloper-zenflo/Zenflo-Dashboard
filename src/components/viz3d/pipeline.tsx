import Link from "next/link";
import { Prism, compact, type Tone } from "./prism";

export type Stage = {
  label: string;
  value: number;
  money?: boolean;
  note?: string; // second line under the label, e.g. an amount
  href?: string;
  tone: Tone;
  flow?: boolean; // false = a side branch (dashed track, no moving dots)
};

const GAP = 160; // distance between stages (px)
const NODE = 74;
const MIN_H = 10;
const MAX_H = 70;

// A status flow in 3D: one platform per stage (height = how many are there,
// figure painted on top), joined by glowing tracks with dots moving forward
// to show the direction work flows. Pure CSS: dots move by transform only.
export function Pipeline3D({ stages, label }: { stages: Stage[]; label: string }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  const width = (stages.length - 1) * GAP + NODE;
  return (
    <div className="pipe-stage" role="img" aria-label={`${label}: ${stages.map((s) => `${s.label} ${s.value}`).join(", ")}`}>
      <div className="pipe-fit">
        <div className="pipe-world" style={{ width, height: NODE }}>
          {stages.slice(1).map((s, i) => {
            const len = GAP - NODE;
            return (
              <span
                key={`t${s.label}`}
                className="pipe-track"
                data-flow={s.flow === false ? "false" : "true"}
                style={{ left: i * GAP + NODE, top: NODE / 2 - 3, width: len, ["--len" as string]: `${len + 12}px` }}
              >
                {s.flow === false ? null : [0, 1, 2].map((d) => <span key={d} className="pipe-dot" style={{ ["--d" as string]: d }} />)}
              </span>
            );
          })}
          {stages.map((s, i) => {
            // Square-root scale: small stages stay visible next to big ones.
            const h = s.value ? MIN_H + (MAX_H - MIN_H) * Math.sqrt(s.value / max) : 4;
            const node = (
              <>
                <span className="pipe-halo" />
                <span className="sky-body" style={{ ["--i" as string]: i }}>
                  <Prism tone={s.tone} h={h}>
                    {compact(s.value, s.money)}
                  </Prism>
                </span>
                <span className="pipe-label">
                  {s.label}
                  {s.note ? <small>{s.note}</small> : null}
                </span>
              </>
            );
            const style = { left: i * GAP, top: 0 };
            return s.href ? (
              <Link key={s.label} href={s.href} className="pipe-node" style={style} aria-label={`${s.label}: ${s.value}. Open the list.`}>
                {node}
              </Link>
            ) : (
              <span key={s.label} className="pipe-node" style={style}>
                {node}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
