"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Same validated pair as the other report charts: indigo = target, teal = achieved.
const TARGET = "#6366f1";
const ACHIEVED = "#0d9488";
const axis = { fontSize: 11, fill: "#64748b" };
const tooltip = { borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12 };
const short = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export type TrendPoint = { day: string; target: number; achieved: number | null; targetRevenue: number; actualRevenue: number | null };

// Small multiples, each on its own scale: logins (target vs achieved),
// achievement %, and revenue (target vs actual).
export function TargetsChart({ data }: { data: TrendPoint[] }) {
  const rows = data.map((d) => ({
    ...d,
    label: short(d.day),
    pct: d.achieved !== null && d.target ? Math.round((d.achieved / d.target) * 1000) / 10 : null,
  }));
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <figure className="lg:col-span-2">
        <figcaption className="mb-2 text-sm font-medium">Daily logins: target vs achieved</figcaption>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barGap={1} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} interval="preserveStartEnd" minTickGap={14} />
              <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} width={44} />
              <Tooltip cursor={{ fill: "rgba(148,163,184,0.15)" }} contentStyle={tooltip} formatter={(v: number, n: string) => [v === null ? "not yet known" : n === "Target" && v === 0 ? "not set" : v.toLocaleString("en-IN"), n]} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="target" name="Target" fill={TARGET} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
              <Bar dataKey="achieved" name="Achieved" fill={ACHIEVED} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
      <div className="grid gap-6">
        <figure>
          <figcaption className="mb-2 text-sm font-medium">Achievement % (achieved ÷ target)</figcaption>
          <div className="h-24 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" hide />
                <YAxis tick={axis} tickLine={false} axisLine={false} width={44} domain={[(min: number) => Math.max(0, Math.floor(min / 10) * 10), 100]} tickFormatter={(v: number) => `${v}%`} />
                <ReferenceLine y={100} stroke="#94a3b8" strokeDasharray="3 3" />
                <Tooltip contentStyle={tooltip} formatter={(v: number) => [`${v}%`, "Achievement"]} />
                <Line dataKey="pct" stroke={ACHIEVED} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </figure>
        <figure>
          <figcaption className="mb-2 text-sm font-medium">Revenue per day: target vs actual</figcaption>
          <div className="h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={rows} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={TARGET} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={TARGET} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="revA" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={ACHIEVED} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={ACHIEVED} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" hide />
                <YAxis tick={axis} tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={tooltip} formatter={(v: number, n: string) => [v === null || v === undefined ? "not yet known" : n === "Target revenue" && v === 0 ? "not set" : rupees(v), n]} />
                <Area dataKey="targetRevenue" name="Target revenue" stroke={TARGET} strokeWidth={1.5} strokeDasharray="4 3" fill="url(#rev)" isAnimationActive={false} />
                <Area dataKey="actualRevenue" name="Actual revenue" stroke={ACHIEVED} strokeWidth={2} fill="url(#revA)" connectNulls={false} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </figure>
      </div>
    </div>
  );
}
