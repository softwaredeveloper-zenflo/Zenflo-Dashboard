"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Bars are shaded light-to-dark across their width (a lit left face, darker
// right face), which reads as a rounded 3D column without any extra rendering.
export function CityChart({ data }: { data: { city: string; deployed: number; idle: number }[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="28%">
          <defs>
            <linearGradient id="bar-deployed" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" style={{ stopColor: "rgb(var(--accent-400))" }} />
              <stop offset="45%" style={{ stopColor: "rgb(var(--accent-600))" }} />
              <stop offset="100%" style={{ stopColor: "rgb(var(--accent-800))" }} />
            </linearGradient>
            <linearGradient id="bar-idle" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#f87171" />
              <stop offset="45%" stopColor="#dc2626" />
              <stop offset="100%" stopColor="#991b1b" />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="city" tick={{ fontSize: 12, fill: "#475569" }} interval={0} angle={-25} textAnchor="end" height={56} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 12, fill: "#64748b" }} allowDecimals={false} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ fill: "rgb(var(--accent-500) / 0.08)", radius: 6 }}
            contentStyle={{
              borderRadius: 12,
              border: "1px solid rgb(226 232 240)",
              boxShadow: "0 12px 28px -8px rgb(15 23 42 / 0.25)",
              fontSize: 12,
            }}
          />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {/* Legend swatch takes "color"; the bar itself uses the shaded gradient. */}
          <Bar dataKey="deployed" name="Deployed" stackId="a" fill="url(#bar-deployed)" color="rgb(var(--accent-600))" animationDuration={700} />
          <Bar dataKey="idle" name="Idle" stackId="a" fill="url(#bar-idle)" color="#dc2626" radius={[6, 6, 0, 0]} animationDuration={700} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
