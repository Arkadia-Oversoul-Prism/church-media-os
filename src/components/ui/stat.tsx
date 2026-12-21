import Link from "next/link";
import type { ReactNode } from "react";

export function StatTile({
  label,
  value,
  hint,
  tone = "default",
  href,
  icon,
  actionLabel,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "caution" | "critical" | "positive";
  href?: string;
  icon?: ReactNode;
  actionLabel?: string;
}) {
  const toneClass =
    tone === "caution"
      ? "text-caution"
      : tone === "critical"
        ? "text-critical"
        : tone === "positive"
          ? "text-positive"
          : "text-forest";

  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="eyebrow">{label}</p>
        {icon ? <span className="text-ink-soft/70">{icon}</span> : null}
      </div>
      <p className={`stat-value mt-2.5 ${toneClass}`}>{value}</p>
      {hint ? <p className="mt-2 text-xs leading-snug text-ink-muted">{hint}</p> : null}
      {href && actionLabel ? (
        <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-forest">
          {actionLabel}
          <span aria-hidden>→</span>
        </span>
      ) : null}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="card block px-4 py-4 transition-colors hover:border-brass/60 focus-visible:border-brass"
      >
        {body}
      </Link>
    );
  }

  return <div className="card px-4 py-4">{body}</div>;
}
