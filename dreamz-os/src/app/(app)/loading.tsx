// Shown instantly while a section's server data loads, so switching pages never looks frozen.
export default function AppSectionLoading() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading section">
      <div className="h-7 w-56 max-w-full rounded-lg bg-[#e9e6da]" />
      <div className="h-4 w-80 max-w-full rounded bg-[#efede4]" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-xl border border-[#eceee6] bg-[#faf9f4]" />)}
      </div>
    </div>
  );
}
