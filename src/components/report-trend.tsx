"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Two validated series colours (indigo / teal: pass colour-blind and contrast
// checks on white). Fixed hex, so a theme change never repaints the meaning.
const FIRST = "#6366f1";
const SECOND = "#0d9488";

type Point = { day: string; ticketsRaised: number; ticketsResolved: number; movements: number; movementsDone: number; expenseAmount: number };

const short = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const axis = { fontSize: 11, fill: "#64748b" };

// Small multiples: one chart per measure, each on its own scale (never two
// y-axes on one chart).
export function ReportTrend({ data }: { data: Point[] }) {
  const rows = data.map((d) => ({ ...d, label: short(d.day) }));
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Mini title="Service tickets" rows={rows} series={[["ticketsRaised", "Raised", FIRST], ["ticketsResolved", "Resolved", SECOND]]} />
      <Mini title="Vehicle movements" rows={rows} series={[["movements", "Requested", FIRST], ["movementsDone", "Completed", SECOND]]} />
      <Mini title="Expenses submitted (₹)" rows={rows} series={[["expenseAmount", "Amount", SECOND]]} money />
    </div>
  );
}

function Mini({
  title,
  rows,
  series,
  money,
}: {
  title: string;
  rows: (Point & { label: string })[];
  series: [key: keyof Point, name: string, color: string][];
  money?: boolean;
}) {
  return (
    <figure>
      <figcaption className="mb-2 text-sm font-medium">{title}</figcaption>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 4, left: money ? 4 : -20, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} interval="preserveStartEnd" minTickGap={12} />
            <YAxis
              tick={axis}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              width={money ? 56 : 40}
              tickFormatter={(v: number) => (money ? (v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`) : String(v))}
            />
            <Tooltip
              cursor={{ fill: "rgba(148,163,184,0.15)" }}
              formatter={(v: number, name: string) => [money ? rupees(v) : v.toLocaleString("en-IN"), name]}
              labelStyle={{ color: "#0f172a", fontWeight: 600 }}
              contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12 }}
            />
            {series.length > 1 ? <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#334155" }} /> : null}
            {series.map(([key, name, color]) => (
              <Bar key={key} dataKey={key} name={name} fill={color} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
