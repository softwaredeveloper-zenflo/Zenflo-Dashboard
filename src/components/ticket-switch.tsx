import Link from "next/link";
import { TICKET_SERVICES, TICKET_SERVICE_LABEL, type TicketService } from "@/lib/constants";
import { cn } from "@/lib/utils";

// Rental / Leasing switch in the Service Tickets header.
export function TicketSwitch({ active }: { active: TicketService }) {
  const tabs = TICKET_SERVICES.map((s) => ({ key: s, label: TICKET_SERVICE_LABEL[s], href: s === "rental" ? "/tickets" : `/tickets?service=${s}` }));
  return (
    <div className="inline-flex rounded-lg border border-border bg-white/70 p-0.5" role="tablist" aria-label="Service">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          role="tab"
          aria-selected={t.key === active}
          className={cn("rounded-md px-3.5 py-1.5 text-sm font-medium transition", t.key === active ? "bg-teal-700 text-white shadow-sm" : "text-muted-foreground hover:text-foreground")}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
