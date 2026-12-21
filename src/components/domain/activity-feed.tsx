import { formatRelative } from "@/lib/format";
import { Timeline } from "@/components/ui/misc";
import { EmptyState } from "@/components/ui/empty-state";

export type ActivityEntry = {
  id: string;
  actorName: string;
  action: string;
  summary: string;
  createdAt: Date | string;
};

export function ActivityFeed({
  events,
  emptyTitle = "No activity yet",
  emptyDescription = "Accountability records appear here as the team works.",
}: {
  events: ActivityEntry[];
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (events.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <Timeline
      items={events.map((event) => ({
        id: event.id,
        title: event.summary,
        meta: formatRelative(event.createdAt),
        body: <span className="text-xs text-ink-soft">{event.actorName}</span>,
        tone: event.action.includes("completed") || event.action.includes("approved") ? "brass" : "default",
      }))}
    />
  );
}
