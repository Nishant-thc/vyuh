export default function SiteWorkspaceLoading() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="space-y-3 border-b border-slate-200 pb-3">
        <div className="flex items-center justify-between">
          <div className="h-4 w-56 bg-slate-200 rounded" />
          <div className="h-7 w-72 bg-slate-200 rounded-lg" />
        </div>
        <div className="flex gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-5 w-16 bg-slate-200 rounded" />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="h-3 w-20 bg-slate-200 rounded" />
            <div className="h-7 w-28 bg-slate-200 rounded" />
            <div className="h-10 w-full bg-slate-100 rounded" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 h-64" />
        <div className="bg-white border border-slate-200 rounded-xl p-5 h-64" />
      </div>
    </div>
  );
}
