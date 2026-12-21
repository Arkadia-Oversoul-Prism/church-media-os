export function ProgressBar({
  value,
  label,
  tone = "brass",
}: {
  value: number;
  label?: string;
  tone?: "brass" | "positive" | "caution";
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const barTone = tone === "positive" ? "bg-positive" : tone === "caution" ? "bg-caution" : "bg-brass";

  return (
    <div>
      {label ? (
        <div className="mb-1 flex items-center justify-between text-xs text-ink-muted">
          <span>{label}</span>
          <span className="font-medium text-ink">{clamped}%</span>
        </div>
      ) : null}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-ivory-200">
        <div className={`h-full rounded-full ${barTone}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}
