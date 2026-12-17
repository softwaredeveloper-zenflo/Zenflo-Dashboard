import Image from "next/image";
import { cn } from "@/lib/utils";

// Zenflo brand images (public/brand). The "zf" mark alone, or the full logo
// with the "zenflo" wordmark; `light` uses white "zen" text for dark backgrounds.
export function BrandMark({ className, label = "Zenflo" }: { className?: string; label?: string }) {
  return <Image src="/brand/zenflo-mark.png" alt={label} width={134} height={105} priority className={cn("h-8 w-auto shrink-0 select-none", className)} />;
}

export function BrandLogo({ className, light = false, label = "Zenflo" }: { className?: string; light?: boolean; label?: string }) {
  return (
    <Image
      src={light ? "/brand/zenflo-logo-light.png" : "/brand/zenflo-logo.png"}
      alt={label}
      width={153}
      height={165}
      priority
      className={cn("h-24 w-auto shrink-0 select-none", className)}
    />
  );
}
