import type { ReactNode } from "react";

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="font-display text-xl text-midnight">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-ink-muted">{description}</p> : null}
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="py-2">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 text-sm text-ink">{children}</dd>
    </div>
  );
}

export function Timeline({
  items,
}: {
  items: Array<{ id: string; title: ReactNode; meta?: ReactNode; body?: ReactNode; tone?: "default" | "gold" }>;
}) {
  return (
    <ol className="relative space-y-4 border-l border-line pl-5">
      {items.map((item) => (
        <li key={item.id} className="relative">
          <span
            className={`absolute -left-[1.47rem] top-1.5 h-2 w-2 rounded-full ${
              item.tone === "gold" ? "bg-gold" : "bg-midnight-600"
            }`}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium text-ink">{item.title}</p>
            {item.meta ? <p className="text-xs text-ink-soft">{item.meta}</p> : null}
          </div>
          {item.body ? <div className="mt-1 text-sm text-ink-muted">{item.body}</div> : null}
        </li>
      ))}
    </ol>
  );
}

export function Divider({ className = "" }: { className?: string }) {
  return <hr className={`border-line/80 ${className}`} />;
}

export function Alert({
  tone = "info",
  children,
  title,
}: {
  tone?: "info" | "success" | "warning" | "error";
  title?: string;
  children: ReactNode;
}) {
  const tones = {
    info: "border-info/25 bg-info/5 text-info",
    success: "border-positive/25 bg-positive/5 text-positive",
    warning: "border-caution/30 bg-caution/5 text-caution",
    error: "border-critical/30 bg-critical/5 text-critical",
  } as const;

  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${tones[tone]}`} role="status">
      {title ? <p className="font-medium">{title}</p> : null}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}
