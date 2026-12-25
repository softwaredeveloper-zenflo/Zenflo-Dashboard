"use client";

import {
  ArrowLeftRight,
  BarChart3,
  ChevronDown,
  ClipboardCheck,
  HeartPulse,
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
import { BrandMark } from "@/components/brand-logo";
import { cn } from "@/lib/utils";

const ICONS = {
  dashboard: LayoutDashboard,
  vehicles: Truck,
  drivers: Users,
  assignments: Link2,
  movements: ArrowLeftRight,
  approvals: ClipboardCheck,
  tickets: Wrench,
  fitness: HeartPulse,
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

export type NavItem = { key: keyof typeof ICONS; label: string; href: string | null; badge?: number; children?: NavItem[] };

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
          "bg-[radial-gradient(120%_60%_at_0%_0%,rgb(59_193_93/0.22),transparent_60%),linear-gradient(180deg,#0d3320_0%,#082416_100%)]",
          collapsed ? "lg:w-16" : "lg:w-64",
          mobileOpen ? "w-64 translate-x-0" : "w-64 -translate-x-full lg:translate-x-0",
        )}
      >
        <Link href="/dashboard" className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-[14px]" title="Zenflo Solutions · Dashboard">
          <BrandMark className="h-8 w-9 object-contain" label="Zenflo Solutions" />
          <span className={cn("zf-word truncate text-[15px] font-black tracking-tight", collapsed && "lg:hidden")}>
            Zenflo <span className="font-medium text-[#5fd67f]">Solutions</span>
          </span>
        </Link>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {nav.map((item) => (
            <NavEntry key={item.key} item={item} pathname={pathname} collapsed={collapsed} />
          ))}
        </nav>
        <div className={cn("flex items-center gap-3 border-t border-white/10 p-3", collapsed && "lg:justify-center")}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-600 to-slate-800 text-xs font-semibold text-white ring-2 ring-[#3bc15d]/50">
            {initials(user.fullName)}
          </span>
          <div className={cn("min-w-0 text-xs", collapsed && "lg:hidden")}>
            <p className="truncate font-medium text-slate-100">{user.fullName}</p>
            <p className="truncate text-[#5fd67f]/90">{user.roleLabel}</p>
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

const isActive = (href: string | null, pathname: string) => (href ? pathname === href || pathname.startsWith(`${href}/`) : false);

// One sidebar entry. An entry with children (e.g. Vehicle Management ->
// Vehicle Assignment) shows them underneath while it or a child is open; the
// chevron opens or closes them by hand.
function NavEntry({ item, pathname, collapsed }: { item: NavItem; pathname: string; collapsed: boolean }) {
  const kids = item.children ?? [];
  const childActive = kids.some((k) => isActive(k.href, pathname));
  const selfActive = isActive(item.href, pathname);
  const [open, setOpen] = React.useState(selfActive || childActive);
  React.useEffect(() => {
    if (selfActive || childActive) setOpen(true);
  }, [selfActive, childActive]);

  return (
    <div>
      <div className="relative flex items-center">
        {/* While closed, a child's pending count (e.g. approvals) shows on the parent. */}
        <NavLink item={open ? item : { ...item, badge: (item.badge ?? 0) + kids.reduce((s, k) => s + (k.badge ?? 0), 0) || undefined }} active={selfActive} collapsed={collapsed} className="flex-1" />
        {kids.length ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? `Hide ${item.label} pages` : `Show ${item.label} pages`}
            aria-expanded={open}
            className={cn("absolute right-1.5 rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white", collapsed && "lg:hidden")}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </button>
        ) : null}
      </div>
      {kids.length && open ? (
        <div className={cn("mt-1 space-y-1 border-l border-white/10 pl-2", collapsed ? "lg:ml-0 lg:border-0 lg:pl-0" : "ml-5")}>
          {kids.map((k) => (
            <NavLink key={k.key} item={k} active={isActive(k.href, pathname)} collapsed={collapsed} small />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NavLink({ item, active, collapsed, small = false, className }: { item: NavItem; active: boolean; collapsed: boolean; small?: boolean; className?: string }) {
  const Icon = ICONS[item.key];
  const cls = cn(
    "group relative flex items-center gap-3 rounded-lg px-3 text-sm transition-colors duration-200",
    small ? "py-2" : "py-2.5",
    item.children?.length && !collapsed && "pr-9",
    active ? "bg-[#3bc15d]/25 font-medium text-white" : "text-white/70 hover:bg-white/[0.08] hover:text-white",
    className,
  );
  const inner = (
    <>
      {/* Green edge on the active item */}
      <span aria-hidden className={cn("absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-[#3bc15d]", active ? "opacity-100" : "opacity-0")} />
      <Icon className={cn("shrink-0", small ? "h-4 w-4" : "h-[18px] w-[18px]")} />
      <span className={cn("flex-1 truncate", collapsed && "lg:hidden")}>{item.label}</span>
      {item.badge ? (
        <span className={cn("rounded-full bg-amber-400 px-1.5 text-xs font-bold text-slate-900", collapsed && "lg:hidden")}>{item.badge}</span>
      ) : null}
    </>
  );
  return item.href ? (
    <Link href={item.href} className={cls} title={item.label}>
      {inner}
    </Link>
  ) : (
    <div className={cn(cls, "cursor-not-allowed opacity-50")} title={item.label}>
      {inner}
    </div>
  );
}
