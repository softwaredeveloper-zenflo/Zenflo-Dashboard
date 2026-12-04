// Shown instantly inside the app shell while a page's data loads, so a click
// on the sidebar responds at once instead of waiting for the server.
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2">
        <div className="skeleton h-8 w-64" />
        <div className="skeleton h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="surface space-y-3 border-t-4 border-t-slate-200 p-5">
            <div className="skeleton h-4 w-28" />
            <div className="skeleton h-8 w-20" />
          </div>
        ))}
      </div>
      <div className="surface space-y-3 p-5">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton h-6 w-full" />
        ))}
      </div>
    </div>
  );
}
