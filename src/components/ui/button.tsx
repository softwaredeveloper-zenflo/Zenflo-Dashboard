import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[transform,box-shadow,background-color] duration-150 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-gradient-to-b from-teal-600 to-teal-700 text-white shadow-button hover:-translate-y-px hover:from-teal-500 hover:to-teal-700 hover:shadow-glow active:shadow-none",
        outline: "border border-slate-200 bg-white shadow-elev-1 hover:-translate-y-px hover:border-teal-300 hover:shadow-elev-2 active:shadow-none",
        ghost: "hover:bg-muted",
        destructive: "bg-gradient-to-b from-red-500 to-red-700 text-white shadow-[0_1px_0_rgb(255_255_255/0.25)_inset,0_-2px_0_rgb(0_0_0/0.15)_inset,0_2px_6px_-1px_rgb(185_28_28/0.45)] hover:-translate-y-px active:shadow-none",
      },
      size: {
        default: "h-9 px-4",
        sm: "h-8 px-3 text-xs",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, ...props }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
));
Button.displayName = "Button";
