// A template re-mounts on every navigation (unlike the layout), so each page
// fades up into place. CSS-only: 260ms on transform/opacity, no JavaScript.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-rise">{children}</div>;
}
