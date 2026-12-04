import { Activity, ArrowRight, Clock, IndianRupee, Truck, Wrench } from "lucide-react";
import Link from "next/link";
import { Ring3D } from "./viz3d/ring";
import { Skyline3D } from "./viz3d/skyline";
import { LiveClock } from "./live-clock";

type Pulse = { label: string; value: string; href: string; tone: "amber" | "red" | "sky" | "violet"; icon: "move" | "ticket" | "expense" | "idle" };

const ICON = { move: Truck, ticket: Wrench, expense: IndianRupee, idle: Activity };
const TONE = {
  amber: "bg-amber-400 shadow-[0_0_12px_2px_rgba(251,191,36,0.7)]",
  red: "bg-red-400 shadow-[0_0_12px_2px_rgba(248,113,113,0.7)]",
  sky: "bg-sky-400 shadow-[0_0_12px_2px_rgba(56,189,248,0.7)]",
  violet: "bg-violet-400 shadow-[0_0_12px_2px_rgba(167,139,250,0.7)]",
};

function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

// The dark "Fleet Command" panel at the top of the Main Dashboard: greeting,
// live clock, the deployed-share ring, the things waiting on someone, and the
// 3D skyline of vehicles by city.
export function CommandDeck({
  name,
  deployedPct,
  deployed,
  total,
  pulses,
  cities,
}: {
  name: string;
  deployedPct: number | null;
  deployed: number;
  total: number;
  pulses: Pulse[];
  cities: { cityId: string | null; city: string; deployed: number; idle: number }[] | null;
}) {
  return (
    <section aria-label="Fleet command" className="deck">
      <div className="deck-grid" aria-hidden />
      <div className="deck-glow" aria-hidden />
      <div className="relative z-[1] grid grid-cols-[minmax(0,1fr)] gap-6 p-5 sm:p-6 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              Fleet command · live
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">
              {greeting()}, {name.split(" ")[0]}
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-400">
              <Clock className="h-3.5 w-3.5" /> <LiveClock />
            </p>
          </div>

          {deployedPct !== null ? (
            <div className="flex items-center gap-4">
              <Ring3D percent={deployedPct} label="Deployed" sub={`${deployed.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")}`} />
            </div>
          ) : null}

          {pulses.length ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
              {pulses.map((p) => {
                const Icon = ICON[p.icon];
                return (
                  <Link key={p.label} href={p.href} className="deck-chip group">
                    <span className={`h-2 w-2 shrink-0 animate-pulse rounded-full ${TONE[p.tone]}`} />
                    <Icon className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-white" />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-300 group-hover:text-white">{p.label}</span>
                    <span className="text-sm font-semibold tabular-nums text-white">{p.value}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 -translate-x-1 text-slate-500 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>

        {cities?.length ? (
          <div className="min-w-0">
            <p className="mb-1 text-sm font-medium text-slate-200">Fleet skyline · vehicles by city</p>
            <Skyline3D
              items={cities.map((c) => ({ key: c.cityId ?? c.city, label: c.city, href: c.cityId ? `/vehicles?city=${c.cityId}` : "/vehicles", values: [c.deployed, c.idle] }))}
              series={[
                { label: "Deployed", tone: "teal" },
                { label: "Idle", tone: "red" },
              ]}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
