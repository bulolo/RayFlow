const rowSkeletons = Array.from({ length: 6 });

export function ResourcePanelSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="min-w-0 border border-border-subtle bg-white">
      <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <div className="h-4 w-4 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
          <div className="h-8 w-28 animate-pulse rounded-md bg-slate-100" />
        </div>
      </div>
      <div className="border-b border-border-subtle p-4">
        <div className="h-9 max-w-sm animate-pulse rounded-lg bg-slate-100" />
      </div>
      <div className="overflow-hidden">
        <div className="grid h-10 grid-cols-[1fr_1fr_1fr_1fr_7rem] items-center gap-4 bg-slate-50 px-4">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-3 animate-pulse rounded bg-slate-200" />
          ))}
        </div>
        {rowSkeletons.slice(0, rows).map((_, rowIndex) => (
          <div key={rowIndex} className="grid h-12 grid-cols-[1fr_1fr_1fr_1fr_7rem] items-center gap-4 border-t border-border-subtle px-4">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="h-3 animate-pulse rounded bg-slate-100"
                style={{ width: `${index === 0 ? 78 : index === 4 ? 62 : 88}%` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
