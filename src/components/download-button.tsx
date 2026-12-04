import { Download } from "lucide-react";
import { buttonVariants } from "./ui/button";

// "Download Excel" link for a module's /export route. Pass the page's current
// filters so the file matches what is on screen. Plain <a download>: the
// browser handles the file; no JavaScript needed.
export function DownloadButton({ href, params, label = "Download Excel" }: { href: string; params?: Record<string, string | undefined>; label?: string }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v && k !== "page") q.set(k, v);
  const url = q.size ? `${href}?${q}` : href;
  return (
    <a href={url} download className={buttonVariants({ variant: "outline" })} title="Downloads the records matching the current filters">
      <Download className="mr-1.5 h-4 w-4" aria-hidden />
      {label}
    </a>
  );
}
