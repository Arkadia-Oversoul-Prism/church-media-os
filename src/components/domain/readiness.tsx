import Link from "next/link";
import { AlertTriangle, Check, CircleDashed, Minus } from "lucide-react";
import type { ReadinessComponent } from "@/lib/domain/overview";
import { ProgressBar } from "@/components/ui/progress";

const STATE_STYLES = {
  complete: { icon: Check, ring: "border-positive/30 bg-positive/10 text-positive" },
  partial: { icon: Minus, ring: "border-brass/40 bg-brass/10 text-brass-700" },
  missing: { icon: CircleDashed, ring: "border-line bg-ivory-100 text-ink-soft" },
  blocked: { icon: AlertTriangle, ring: "border-critical/30 bg-critical/10 text-critical" },
} as const;

export function ReadinessChecklist({
  components,
  score,
}: {
  components: ReadinessComponent[];
  score: number | null;
}) {
  return (
    <div>
      <div className="mb-4">
        {score === null ? (
          <p className="text-sm text-ink-muted">
            Readiness is not yet measurable. Add production tasks, assignments or equipment to this service.
          </p>
        ) : (
          <ProgressBar
            value={score}
            label="Recorded readiness"
            tone={score === 100 ? "positive" : score < 50 ? "caution" : "brass"}
          />
        )}
      </div>
      <ul className="space-y-1">
        {components.map((component) => {
          const style = STATE_STYLES[component.state];
          const Icon = style.icon;
          return (
            <li key={component.key}>
              <Link
                href={component.href}
                className="flex items-start gap-3 rounded-md px-2 py-2 transition-colors hover:bg-ivory-100/70"
              >
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${style.ring}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-ink">{component.label}</span>
                    <span className="numeric text-xs text-ink-soft">
                      {component.total > 0 ? `${component.done}/${component.total}` : "—"}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-ink-muted">{component.detail}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
