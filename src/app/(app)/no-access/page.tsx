import { EmptyState } from "@/components/ui/card";

export default function NoAccess() {
  return (
    <div className="rounded-lg border border-border bg-card">
      <EmptyState title="You do not have access to this page" hint="Ask an Admin to grant the permission you need." />
    </div>
  );
}
