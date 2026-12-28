export default function Loading() {
  return (
    <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
      <div className="h-8 w-56 rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
        ))}
      </div>
      <div className="h-72 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
      <p className="text-sm text-zinc-500">Loading price history…</p>
    </div>
  );
}
