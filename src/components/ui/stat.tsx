import type { ReactNode } from "react";

export function StatTile({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "caution" | "critical" | "positive";
}) {
  const toneClass =
    tone === "caution"
      ? "text-caution"
      : tone === "critical"
        ? "text-critical"
        : tone === "positive"
          ? "text-positive"
          : "text-midnight";

  return (
    <div className="card px-5 py-4">
      <p className="eyebrow">{label}</p>
      <p className={`mt-2 font-display text-3xl leading-none ${toneClass}`}>{value}</p>
      {hint ? <p className="mt-2 text-xs text-ink-muted">{hint}</p> : null}
    </div>
  );
}
