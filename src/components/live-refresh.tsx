"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { cn } from "@/lib/utils";

// Keeps a server-rendered page live: re-renders it from the server every
// `seconds` while the tab is visible (and right away when the tab comes back),
// without losing scroll position. Shows when the figures were last read.
export function LiveRefresh({ seconds = 60, className }: { seconds?: number; className?: string }) {
  const router = useRouter();
  const [busy, startTransition] = React.useTransition();
  const [at, setAt] = React.useState<Date | null>(null);

  const refresh = React.useCallback(() => {
    startTransition(() => router.refresh());
    setAt(new Date());
  }, [router]);

  React.useEffect(() => {
    setAt(new Date());
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, seconds * 1000);
    const onShow = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [refresh, seconds]);

  return (
    <button
      type="button"
      onClick={refresh}
      title="Refresh now"
      className={cn("inline-flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs text-muted-foreground shadow-elev-1 transition hover:text-foreground", className)}
    >
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-500" />
      </span>
      Live{at ? ` · ${at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : ""}
      <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} aria-hidden />
    </button>
  );
}
