import Link from "next/link";
import { buttonVariants } from "./ui/button";

// Keeps the current filters while changing page.
export function Pagination({
  basePath,
  params,
  page,
  pageSize,
  total,
}: {
  basePath: string;
  params: Record<string, string>;
  page: number;
  pageSize: number;
  total: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-sm text-muted-foreground">
      <span>
        Showing {from}-{to} of {total.toLocaleString("en-IN")}
      </span>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Link href={link(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Previous
          </Link>
        ) : null}
        <span>
          Page {Math.min(page, pages)} of {pages}
        </span>
        {page < pages ? (
          <Link href={link(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Next
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function FilterSelect({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      <select
        name={name}
        defaultValue={value}
        className="h-9 min-w-[9rem] rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">All</option>
        {options.map((o, i) => (
          <option key={`${i}:${o.value}`} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// keep: params that stay set through Apply and Clear (e.g. which service).
export function FilterBar({ basePath, keep, children }: { basePath: string; keep?: Record<string, string>; children: React.ReactNode }) {
  const kept = Object.entries(keep ?? {}).filter(([, v]) => v);
  const clearHref = kept.length ? `${basePath}?${new URLSearchParams(kept).toString()}` : basePath;
  return (
    <form method="get" action={basePath} className="flex flex-wrap items-end gap-3 border-b border-border p-3">
      {kept.map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
      <button type="submit" className={buttonVariants({ size: "sm" })}>
        Apply
      </button>
      <Link href={clearHref} className={buttonVariants({ variant: "ghost", size: "sm" })}>
        Clear
      </Link>
    </form>
  );
}

export function SearchInput({ value, placeholder }: { value: string; placeholder: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      Search
      <input
        name="q"
        defaultValue={value}
        placeholder={placeholder}
        className="h-9 w-56 rounded-md border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  );
}
