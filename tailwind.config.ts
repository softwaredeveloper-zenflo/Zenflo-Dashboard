import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        primary: { DEFAULT: "rgb(var(--accent-700) / <alpha-value>)", foreground: "hsl(var(--primary-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        ring: "rgb(var(--accent-600) / <alpha-value>)",
        // The brand accent. Every teal-* class follows the theme picked in the header.
        teal: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((s) => [s, `rgb(var(--accent-${s}) / <alpha-value>)`])),
      },
      borderRadius: { lg: "0.875rem", md: "0.5rem", sm: "0.375rem" },
      // Layered shadows: a tight contact shadow plus a soft ambient one reads as real depth.
      boxShadow: {
        "elev-1": "0 1px 2px rgb(15 23 42 / 0.06), 0 2px 6px -1px rgb(15 23 42 / 0.06), inset 0 1px 0 rgb(255 255 255 / 0.8)",
        "elev-2": "0 2px 4px rgb(15 23 42 / 0.06), 0 12px 28px -8px rgb(15 23 42 / 0.18), inset 0 1px 0 rgb(255 255 255 / 0.8)",
        "elev-3": "0 4px 8px rgb(15 23 42 / 0.08), 0 24px 48px -12px rgb(15 23 42 / 0.28), inset 0 1px 0 rgb(255 255 255 / 0.9)",
        button: "0 1px 0 rgb(255 255 255 / 0.25) inset, 0 -2px 0 rgb(0 0 0 / 0.15) inset, 0 2px 6px -1px rgb(var(--accent-700) / 0.45)",
        glow: "0 0 0 1px rgb(var(--accent-400) / 0.35), 0 8px 24px -6px rgb(var(--accent-500) / 0.55)",
      },
      keyframes: {
        rise: { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        shimmer: { from: { transform: "translateX(-100%)" }, to: { transform: "translateX(100%)" } },
        float: { "0%,100%": { transform: "translate3d(0,0,0)" }, "50%": { transform: "translate3d(0,-14px,0)" } },
        grow: { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
      },
      animation: {
        rise: "rise 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        shimmer: "shimmer 1.4s ease-in-out infinite",
        float: "float 9s ease-in-out infinite",
        grow: "grow 600ms cubic-bezier(0.22, 1, 0.36, 1) both",
      },
    },
  },
  plugins: [],
};

export default config;
