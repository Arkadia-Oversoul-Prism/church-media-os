export default function ApplicationLoading() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Loading">
      <div className="space-y-3">
        <div className="h-3 w-40 rounded bg-ivory-200" />
        <div className="h-8 w-2/3 max-w-md rounded bg-ivory-200" />
        <div className="h-4 w-1/2 max-w-sm rounded bg-ivory-200/70" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="h-24 rounded-xl border border-line bg-white" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="h-72 rounded-xl border border-line bg-white xl:col-span-2" />
        <div className="h-72 rounded-xl border border-line bg-white" />
      </div>
    </div>
  );
}
