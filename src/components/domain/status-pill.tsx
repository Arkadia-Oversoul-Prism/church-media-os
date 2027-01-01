import { Badge, type BadgeTone } from "@/components/ui/badge";

const MAP: Record<string, { label: string; tone: BadgeTone }> = {
  PLANNED: { label: "Planned", tone: "neutral" },
  DRAFT: { label: "Draft", tone: "muted" },
  IN_PRODUCTION: { label: "In production", tone: "info" },
  IN_REVIEW: { label: "In review", tone: "brass" },
  COMPLETE: { label: "Complete", tone: "positive" },
  DELIVERED: { label: "Delivered", tone: "info" },
  ACCEPTED: { label: "Accepted", tone: "positive" },
  PREPARING: { label: "Preparing", tone: "brass" },
  IN_PROGRESS: { label: "In progress", tone: "info" },
  COMPLETED: { label: "Completed", tone: "positive" },
  CANCELLED: { label: "Cancelled", tone: "critical" },
  TODO: { label: "To do", tone: "neutral" },
  BLOCKED: { label: "Blocked", tone: "critical" },
  GOOD: { label: "Good", tone: "positive" },
  FAIR: { label: "Fair", tone: "caution" },
  NEEDS_REPAIR: { label: "Needs repair", tone: "critical" },
  RETIRED: { label: "Retired", tone: "muted" },
  AVAILABLE: { label: "Available", tone: "positive" },
  CHECKED_OUT: { label: "Checked out", tone: "info" },
  LOW: { label: "Low", tone: "muted" },
  NORMAL: { label: "Normal", tone: "neutral" },
  HIGH: { label: "High", tone: "caution" },
  URGENT: { label: "Urgent", tone: "critical" },
  MEDIUM: { label: "Medium", tone: "caution" },
  CRITICAL: { label: "Critical", tone: "critical" },
  OPEN: { label: "Open", tone: "critical" },
  INVESTIGATING: { label: "Investigating", tone: "caution" },
  RESOLVED: { label: "Resolved", tone: "positive" },
  ORIGINAL: { label: "Original", tone: "neutral" },
  REVIEW: { label: "In review", tone: "brass" },
  APPROVED: { label: "Approved", tone: "positive" },
  PUBLISHED: { label: "Published", tone: "info" },
  ARCHIVED: { label: "Archived", tone: "muted" },
  UNPUBLISHED: { label: "Unpublished", tone: "neutral" },
  SCHEDULED: { label: "Scheduled", tone: "brass" },
  WITHDRAWN: { label: "Withdrawn", tone: "caution" },
  ASSIGNED: { label: "Assigned", tone: "neutral" },
  CONFIRMED: { label: "Confirmed", tone: "positive" },
  DECLINED: { label: "Declined", tone: "critical" },
  ACTIVE: { label: "Active", tone: "positive" },
  INVITED: { label: "Invited", tone: "brass" },
  SUSPENDED: { label: "Suspended", tone: "critical" },
  BEGINNER: { label: "Beginner", tone: "neutral" },
  INTERMEDIATE: { label: "Intermediate", tone: "info" },
  EXPERIENCED: { label: "Experienced", tone: "positive" },
  LEAD: { label: "Lead", tone: "brass" },
  WEEKLY: { label: "Weekly", tone: "positive" },
  BIWEEKLY: { label: "Biweekly", tone: "info" },
  MONTHLY: { label: "Monthly", tone: "neutral" },
  ON_CALL: { label: "On call", tone: "caution" },
  UNAVAILABLE: { label: "Unavailable", tone: "muted" },
  OWNER: { label: "Owner", tone: "brass" },
  ADMIN: { label: "Administrator", tone: "info" },
  DEPARTMENT_LEAD: { label: "Department Lead", tone: "brass" },
  VOLUNTEER: { label: "Volunteer", tone: "neutral" },
  VIEWER: { label: "Viewer", tone: "muted" },
  STALE: { label: "Out of date", tone: "caution" },
  PENDING: { label: "Pending", tone: "neutral" },
  ABANDONED: { label: "Abandoned", tone: "muted" },
  INGEST: { label: "Ingest", tone: "neutral" },
  EDIT: { label: "Edit", tone: "neutral" },
  GRAPHICS: { label: "Graphics", tone: "neutral" },
  COLOR: { label: "Colour", tone: "neutral" },
  AUDIO_MIX: { label: "Audio mix", tone: "neutral" },
  FINISH: { label: "Finish", tone: "info" },
  QUALITY_CHECK: { label: "Quality control", tone: "brass" },
  RECEIVED: { label: "Received", tone: "caution" },
  REFUSED: { label: "Refused", tone: "critical" },
};

export function StatusPill({ value, className = "" }: { value: string; className?: string }) {
  const entry = MAP[value] ?? {
    label: value
      .toLowerCase()
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" "),
    tone: "neutral" as BadgeTone,
  };
  return (
    <Badge tone={entry.tone} className={className}>
      {entry.label}
    </Badge>
  );
}
