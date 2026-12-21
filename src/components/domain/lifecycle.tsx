import { Check } from "lucide-react";

export type LifecycleStage = { key: string; label: string };

export const MEDIA_STAGES: LifecycleStage[] = [
  { key: "ORIGINAL", label: "Original" },
  { key: "REVIEW", label: "Review" },
  { key: "APPROVED", label: "Approved" },
  { key: "PUBLISHED", label: "Published" },
  { key: "ARCHIVED", label: "Archived" },
];

export function LifecycleTrack({
  stages,
  current,
  label = "Lifecycle",
}: {
  stages: LifecycleStage[];
  current?: string | null;
  label?: string;
}) {
  const currentIndex = current ? stages.findIndex((stage) => stage.key === current) : -1;

  return (
    <ol className="grid grid-cols-5 gap-1" aria-label={label}>
      {stages.map((stage, index) => {
        const complete = index < currentIndex;
        const active = index === currentIndex;
        return (
          <li key={stage.key} className="min-w-0">
            <div className="flex items-center" aria-hidden>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ${
                  complete
                    ? "border-positive bg-positive text-white"
                    : active
                      ? "border-brass bg-brass text-forest-950"
                      : "border-line bg-ivory-50 text-ink-soft"
                }`}
              >
                {complete ? <Check className="h-3 w-3" /> : index + 1}
              </span>
              {index < stages.length - 1 ? (
                <span className={`h-px flex-1 ${complete ? "bg-positive/50" : "bg-line"}`} />
              ) : null}
            </div>
            <p
              className={`mt-2 text-[9px] font-medium uppercase leading-tight tracking-tight sm:text-[10px] sm:tracking-wide ${
                active ? "text-forest" : complete ? "text-positive" : "text-ink-soft"
              }`}
              aria-current={active ? "step" : undefined}
            >
              {stage.label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
