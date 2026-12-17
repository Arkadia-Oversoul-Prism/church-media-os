import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarPlus, ClipboardList, Images, ListChecks, Video, Wrench } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getOverview } from "@/lib/domain/overview";
import { formatDate, formatTime, greetingFor } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage() {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "overview.read")) return <AccessDenied />;

  const data = await getOverview(ctx);
  const timeZone = ctx.institution.timezone;
  const firstName = ctx.user.displayName.split(" ")[0];
  const nextService = data.nextService;
  const canCreateService = can(ctx.membership.role, "service.create");
  const canCreateTask = can(ctx.membership.role, "task.create");
  const totalTasks = Object.values(data.taskSummary).reduce((sum, count) => sum + count, 0);
  const completedForNext = nextService ? nextService.tasks.filter((task) => task.status === "COMPLETED").length : 0;

  return (
    <>
      <PageHeader
        eyebrow={`${formatDate(new Date(), timeZone)} · ${ctx.institution.departmentName}`}
        title={`${greetingFor(timeZone)}, ${firstName}`}
        description={
          nextService
            ? `The next gathering is ${nextService.title} on ${formatDate(nextService.startsAt, timeZone)} at ${formatTime(nextService.startsAt, timeZone)}.`
            : "No upcoming services are scheduled yet. Create the first service to begin coordinating production."
        }
        actions={
          <>
            {canCreateService ? (
              <ButtonLink href="/services/new" variant="gold" size="sm">
                <CalendarPlus className="h-4 w-4" /> New service
              </ButtonLink>
            ) : null}
            {canCreateTask ? (
              <ButtonLink href="/production/new" variant="secondary" size="sm">
                <ListChecks className="h-4 w-4" /> New task
              </ButtonLink>
            ) : null}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile
          label="Upcoming services"
          value={data.upcomingServices.length}
          hint={nextService ? `Next: ${formatDate(nextService.startsAt, timeZone)}` : "Nothing scheduled"}
        />
        <StatTile
          label="Open tasks"
          value={data.openTasks}
          hint={data.overdueTasks > 0 ? `${data.overdueTasks} overdue` : "Nothing overdue"}
          tone={data.overdueTasks > 0 ? "caution" : "default"}
        />
        <StatTile
          label="Equipment attention"
          value={data.equipmentSummary.NEEDS_REPAIR}
          hint={`${data.equipmentSummary.checkedOut} checked out of ${data.equipmentSummary.total}`}
          tone={data.equipmentSummary.NEEDS_REPAIR > 0 ? "critical" : "default"}
        />
        <StatTile
          label="Active volunteers"
          value={data.volunteers.active}
          hint={`${data.volunteers.upcomingAssignments} upcoming assignments`}
        />
        <StatTile
          label="Media in review"
          value={data.mediaAwaitingReview}
          hint={`${data.counts.media} assets in the library`}
          tone={data.mediaAwaitingReview > 0 ? "caution" : "default"}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Next service"
              description="Readiness across tasks, volunteers and equipment."
              action={
                nextService ? (
                  <Link
                    href={`/services/${nextService.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-midnight underline decoration-gold underline-offset-4"
                  >
                    Open service <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                ) : null
              }
            />
            {nextService ? (
              <CardBody>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-label text-gold-700">
                      {formatDate(nextService.startsAt, timeZone)}
                    </p>
                    <h3 className="mt-1 font-display text-2xl text-midnight">{nextService.title}</h3>
                    <p className="mt-1 text-sm text-ink-muted">
                      {formatTime(nextService.startsAt, timeZone)} · {nextService.venue}
                    </p>
                  </div>
                  <StatusPill value={nextService.status} />
                </div>

                <div className="mt-5">
                  <ProgressBar
                    value={nextService.tasks.length === 0 ? 0 : (completedForNext / nextService.tasks.length) * 100}
                    label={`Production completion · ${completedForNext}/${nextService.tasks.length} tasks`}
                    tone={
                      nextService.tasks.length > 0 && completedForNext === nextService.tasks.length
                        ? "positive"
                        : "gold"
                    }
                  />
                </div>

                <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line/70 pt-4 text-sm">
                  <div>
                    <dt className="eyebrow">Volunteers</dt>
                    <dd className="mt-1 font-display text-xl text-midnight">{nextService._count.assignments}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow">Equipment</dt>
                    <dd className="mt-1 font-display text-xl text-midnight">{nextService._count.equipment}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow">Media</dt>
                    <dd className="mt-1 font-display text-xl text-midnight">{nextService._count.media}</dd>
                  </div>
                </dl>
              </CardBody>
            ) : (
              <EmptyState
                icon={<CalendarPlus className="h-5 w-5" />}
                title="No service is scheduled"
                description="Create the next Sunday service to coordinate production tasks, volunteers and equipment."
                action={
                  canCreateService ? (
                    <ButtonLink href="/services/new" variant="gold" size="sm">
                      Create the first service
                    </ButtonLink>
                  ) : undefined
                }
              />
            )}
          </Card>

          <Card>
            <CardHeader
              title="Production pipeline"
              description="Institution-wide task status."
              action={
                <Link
                  href="/production"
                  className="inline-flex items-center gap-1 text-xs font-medium text-midnight underline decoration-gold underline-offset-4"
                >
                  All tasks <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <CardBody>
              <div className="space-y-3">
                {(
                  [
                    ["TODO", "To do", "bg-midnight-600"],
                    ["IN_PROGRESS", "In progress", "bg-info"],
                    ["BLOCKED", "Blocked", "bg-critical"],
                    ["COMPLETED", "Completed", "bg-positive"],
                  ] as const
                ).map(([key, label, bar]) => {
                  const count = data.taskSummary[key];
                  const percent = totalTasks === 0 ? 0 : (count / totalTasks) * 100;
                  return (
                    <div key={key}>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="text-ink-muted">{label}</span>
                        <span className="font-medium text-ink">{count}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-ivory-200">
                        <div className={`h-full rounded-full ${bar}`} style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              {data.overdueTasks > 0 ? (
                <p className="mt-4 flex items-center gap-2 rounded-lg border border-caution/30 bg-caution/5 px-3 py-2 text-xs text-caution">
                  <AlertTriangle className="h-4 w-4" />
                  {data.overdueTasks} open {data.overdueTasks === 1 ? "task is" : "tasks are"} past the due date.
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Recent media"
              description="Latest assets registered with the library."
              action={
                <Link
                  href="/media"
                  className="inline-flex items-center gap-1 text-xs font-medium text-midnight underline decoration-gold underline-offset-4"
                >
                  Media library <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            {data.recentMedia.length === 0 ? (
              <EmptyState
                icon={<Images className="h-5 w-5" />}
                title="No media registered"
                description="Upload a service photograph or recording to begin the approval lifecycle."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {data.recentMedia.map((asset) => (
                  <li key={asset.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/media/${asset.id}`} className="truncate text-sm font-medium text-ink hover:underline">
                        {asset.title}
                      </Link>
                      <p className="mt-0.5 truncate text-xs text-ink-muted">
                        {asset.service?.title ?? "No service"} · {asset.uploadedBy.displayName}
                      </p>
                    </div>
                    <StatusPill value={asset.lifecycle} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Equipment condition"
              action={
                <Link href="/equipment" className="text-xs font-medium text-midnight underline decoration-gold underline-offset-4">
                  Manage
                </Link>
              }
            />
            <CardBody className="space-y-3">
              {(
                [
                  ["GOOD", "Good"],
                  ["FAIR", "Fair"],
                  ["NEEDS_REPAIR", "Needs repair"],
                  ["RETIRED", "Retired"],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between text-sm">
                  <span className="text-ink-muted">{label}</span>
                  <span className="font-medium text-ink">{data.equipmentSummary[key]}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-line/70 pt-3 text-sm">
                <span className="text-ink-muted">Checked out</span>
                <span className="font-medium text-ink">{data.equipmentSummary.checkedOut}</span>
              </div>
              {data.equipmentSummary.total === 0 ? (
                <p className="pt-1 text-xs text-ink-soft">
                  <Link href="/equipment/new" className="underline decoration-gold underline-offset-4">
                    Register the first equipment record
                  </Link>
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Volunteers"
              action={
                <Link href="/volunteers" className="text-xs font-medium text-midnight underline decoration-gold underline-offset-4">
                  Roster
                </Link>
              }
            />
            <CardBody className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Active volunteers</span>
                <span className="font-medium text-ink">{data.volunteers.active}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Upcoming assignments</span>
                <span className="font-medium text-ink">{data.volunteers.upcomingAssignments}</span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Open incidents"
              action={
                <Link href="/equipment" className="text-xs font-medium text-midnight underline decoration-gold underline-offset-4">
                  Review
                </Link>
              }
            />
            {data.openIncidents.length === 0 ? (
              <EmptyState
                icon={<Wrench className="h-5 w-5" />}
                title="No open incidents"
                description="Equipment incidents appear here until they are resolved."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {data.openIncidents.map((incident) => (
                  <li key={incident.id} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-ink">{incident.title}</p>
                      <StatusPill value={incident.severity} />
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {incident.equipment?.name ?? incident.service?.title ?? "Unlinked"} ·{" "}
                      {formatDate(incident.occurredAt, timeZone)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Recent activity" description="Accountability across the institution." />
            <CardBody>
              <ActivityFeed
                events={data.recentActivity.map((event) => ({
                  id: event.id,
                  actorName: event.actorName,
                  action: event.action,
                  summary: event.summary,
                  createdAt: event.createdAt,
                }))}
              />
            </CardBody>
          </Card>

          <p className="flex items-center gap-2 px-1 text-xs text-ink-soft">
            <ClipboardList className="h-3.5 w-3.5" />
            {data.counts.services} services · {data.counts.archives} archive records
          </p>
          <p className="flex items-center gap-2 px-1 text-xs text-ink-soft">
            <Video className="h-3.5 w-3.5" />
            {data.counts.equipment} equipment records
          </p>
        </div>
      </div>
    </>
  );
}
