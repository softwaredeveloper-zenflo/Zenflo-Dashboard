"use client";

import {
  ArrowLeftRight,
  BarChart3,
  ClipboardCheck,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Receipt,
  Settings,
  Target,
  Truck,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { signOut } from "@/actions/session";
import { AiChatWidget } from "@/components/ai-assistant";
import { LivingArea, ModeToggle, ThemePicker } from "@/components/ambient";
import { cn } from "@/lib/utils";

const ICONS = {
  dashboard: LayoutDashboard,
  vehicles: Truck,
  drivers: Users,
  assignments: Link2,
  movements: ArrowLeftRight,
  approvals: ClipboardCheck,
  tickets: Wrench,
  expenses: Receipt,
  targets: Target,
  reports: BarChart3,
  users: UserCog,
  settings: Settings,
} as const;

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export type NavItem ={ key: keyof typeof ICONS; label: string; href: string | null; badge?: number };

export function AppShell({
  nav,
  user,
  children,
}: {
  nav: NavItem[];
  user: { fullName: string; email: string; roleLabel: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false); // desktop
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => setMobileOpen(false), [pathname]);

  function toggle() {
    if (window.matchMedia("(min-width: 1024px)").matches) setCollapsed((c) => !c);
    else setMobileOpen((o) => !o);
  }

  return (
    <div className="min-h-screen">
      {mobileOpen ? <div className="fixed inset-0 z-30 animate-rise bg-slate-950/50 backdrop-blur-[2px] lg:hidden" onClick={() => setMobileOpen(false)} /> : null}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex flex-col overflow-hidden text-slate-100 shadow-[8px_0_32px_-12px_rgb(2_6_23/0.5)] transition-[width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          "bg-[radial-gradient(120%_60%_at_0%_0%,rgb(var(--accent-500)/0.18),transparent_60%),linear-gradient(180deg,#0f172a_0%,#0b1222_100%)]",
          collapsed ? "lg:w-16" : "lg:w-64",
          mobileOpen ? "w-64 translate-x-0" : "w-64 -translate-x-full lg:translate-x-0",
        )}
      >
        <div className="flex h-16 items-center gap-3 border-b border-white/5 px-4">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-300 via-teal-500 to-teal-700 text-sm font-black text-white shadow-[0_1px_0_rgb(255_255_255/0.5)_inset,0_-3px_0_rgb(0_0_0/0.25)_inset,0_6px_16px_-4px_rgb(var(--accent-500)/0.7)] [transform:perspective(200px)_rotateX(8deg)]">
            Z
          </span>
          <span className={cn("truncate text-sm font-semibold tracking-wide", collapsed && "lg:hidden")}>
            Zenflo <span className="font-normal text-teal-300">Solutions</span>
          </span>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {nav.map((item) => {
            const Icon = ICONS[item.key];
            const active = item.href ? pathname === item.href || pathname.startsWith(`${item.href}/`) : false;
            const inner = (
              <>
                {/* Lit edge on the active item */}
                <span
                  aria-hidden
                  className={cn(
                    "absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-teal-300 shadow-[0_0_12px_rgb(var(--accent-300)/0.9)] transition-transform duration-300",
                    active ? "scale-y-100" : "scale-y-0",
                  )}
                />
                <Icon className={cn("h-[18px] w-[18px] shrink-0 transition-transform duration-200", item.href && "group-hover:translate-x-0.5 group-hover:scale-110")} />
                <span className={cn("flex-1 truncate", collapsed && "lg:hidden")}>{item.label}</span>
                {item.badge ? (
                  <span
                    className={cn(
                      "rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-1.5 text-xs font-bold text-slate-900 shadow-[0_0_0_2px_rgb(15_23_42),0_0_12px_rgb(251_191_36/0.6)]",
                      collapsed && "lg:hidden",
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
                {!item.href ? <span className={cn("text-[10px] uppercase text-slate-500", collapsed && "lg:hidden")}>Next phase</span> : null}
              </>
            );
            const cls = cn(
              "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-[background-color,color,box-shadow,transform] duration-200",
              active
                ? "bg-gradient-to-r from-teal-500/25 to-teal-500/5 font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_4px_14px_-6px_rgb(var(--accent-500)/0.6)]"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-white",
              !item.href && "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-slate-400",
            );
            return item.href ? (
              <Link key={item.key} href={item.href} className={cls} title={item.label}>
                {inner}
              </Link>
            ) : (
              <div key={item.key} className={cls} title={`${item.label} (next phase)`}>
                {inner}
              </div>
            );
          })}
        </nav>
        <div className={cn("flex items-center gap-3 border-t border-white/5 p-3", collapsed && "lg:justify-center")}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-600 to-slate-800 text-xs font-semibold text-white ring-2 ring-teal-400/40">
            {initials(user.fullName)}
          </span>
          <div className={cn("min-w-0 text-xs", collapsed && "lg:hidden")}>
            <p className="truncate font-medium text-slate-100">{user.fullName}</p>
            <p className="truncate text-teal-300/80">{user.roleLabel}</p>
          </div>
        </div>
      </aside>

      <LivingArea className={cn("min-h-screen transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]", collapsed ? "lg:pl-16" : "lg:pl-64")}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-white/60 bg-white/70 px-4 shadow-[0_1px_0_rgb(15_23_42/0.04),0_8px_24px_-16px_rgb(15_23_42/0.25)] backdrop-blur-md sm:px-6">
          <button
            type="button"
            onClick={toggle}
            aria-label="Toggle navigation"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white shadow-elev-1 transition-transform duration-150 hover:-translate-y-px hover:shadow-elev-2 active:translate-y-0"
          >
            <Menu className="h-4 w-4" />
          </button>
          <p className="flex-1 truncate text-sm font-medium text-slate-500">Vehicle &amp; Driver Management Platform</p>
          <span className="hidden text-sm text-slate-500 lg:inline">{user.email}</span>
          <ModeToggle />
          <ThemePicker />
          <form action={signOut}>
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-elev-1 transition-[transform,box-shadow,color] duration-150 hover:-translate-y-px hover:text-red-600 hover:shadow-elev-2 active:translate-y-0"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </form>
        </header>
        <main className="mx-auto w-full max-w-7xl p-4 pb-24 sm:p-6 sm:pb-24">{children}</main>
      </LivingArea>
      <AiChatWidget firstName={user.fullName.trim().split(/\s+/)[0] || "there"} />
    </div>
  );
}
