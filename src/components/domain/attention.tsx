import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Info } from "lucide-react";
import type { AttentionItem } from "@/lib/domain/overview";

const SEVERITY = {
  critical: { icon: AlertTriangle, dot: "bg-critical", text: "text-critical", label: "Critical" },
  warning: { icon: AlertTriangle, dot: "bg-caution", text: "text-caution", label: "Attention" },
  info: { icon: Info, dot: "bg-info", text: "text-info", label: "For review" },
} as const;

export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center px-6 py-10 text-center">
        <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-positive/30 bg-positive/10 text-positive">
          <CheckCircle2 className="h-5 w-5" />
        </span>
        <p className="font-display text-lg text-forest">Nothing requires attention</p>
        <p className="mt-1 max-w-sm text-sm text-ink-muted">
          No overdue work, blocked tasks, unconfirmed assignments or media decisions are outstanding.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-line/70">
      {items.map((item) => {
        const severity = SEVERITY[item.severity];
        const Icon = severity.icon;
        return (
          <li key={item.id}>
            <Link
              href={item.href}
              className="group flex items-start gap-3 px-5 py-3 transition-colors hover:bg-ivory-100/60"
            >
              <span className={`mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ivory-100 ${severity.text}`}>
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium leading-snug text-ink group-hover:underline group-hover:decoration-brass group-hover:underline-offset-4">
                    {item.title}
                  </span>
                  <span className={`text-[10px] font-semibold uppercase tracking-label ${severity.text}`}>
                    {severity.label}
                  </span>
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-ink-muted">{item.detail}</span>
                <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-forest">
                  {item.action}
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
