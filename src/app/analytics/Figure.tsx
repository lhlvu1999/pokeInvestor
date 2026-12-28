/** A labelled number for the top of an analytics card. */
export function Figure({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
        {label}
      </div>
      <div className="mt-1 tabular-nums tracking-tight text-2xl font-medium">
        {children}
      </div>
      {note && <div className="text-[11px] text-zinc-500 mt-0.5">{note}</div>}
    </div>
  );
}
