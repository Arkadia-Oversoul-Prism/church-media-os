import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "brass" | "positive" | "caution" | "critical" | "info" | "muted" | "dark";

const tones: Record<BadgeTone, string> = {
  neutral: "border-line bg-ivory-100 text-ink-muted",
  brass: "border-brass/40 bg-brass/10 text-brass-700",
  positive: "border-positive/25 bg-positive/10 text-positive",
  caution: "border-caution/25 bg-caution/10 text-caution",
  critical: "border-critical/25 bg-critical/10 text-critical",
  info: "border-info/25 bg-info/10 text-info",
  muted: "border-transparent bg-ivory-200/70 text-ink-soft",
  dark: "border-forest-700 bg-forest text-ivory-100",
};

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-5 ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function DemoBadge() {
  return <Badge tone="brass">Demonstration data</Badge>;
}
