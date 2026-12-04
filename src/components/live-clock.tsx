"use client";

import * as React from "react";

const fmt = (d: Date) =>
  d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: true });

// India-time clock that ticks each minute. Renders nothing until mounted, so
// the server and browser never disagree about the time.
export function LiveClock() {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  return <span suppressHydrationWarning>{now ? `${fmt(now)} IST` : " "}</span>;
}
