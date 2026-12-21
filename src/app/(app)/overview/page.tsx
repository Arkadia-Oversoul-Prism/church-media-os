import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Images,
  ListChecks,
  ShieldCheck,
  Users,
  Video,
  Wrench,
} from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getOverview } from "@/lib/domain/overview";
import { formatDate, formatRelative, formatTime, greetingFor } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { AttentionList } from "@/components/domain/attention";
import { ReadinessChecklist } from "@/components/domain/readiness";
import { StatusPill } from "@/components/domain/status-pill";
import { Badge } from "@/components/ui/badge";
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
  const attentionCount = data.attention.length;
  const criticalCount = data.attention.filter((item) => item.severity === "critical").length;

  return (
    <>
      <PageHeader
        eyebrow={`${formatDate(new Date(), timeZone)} · ${ctx.institution.departmentName} operations`}
        title={`${greetingFor(timeZone)}, ${firstName}`}
        description={
          nextService
            ? `${nextService.title} is the next gathering, ${formatRelative(nextService.startsAt)}. This page shows what is ready, what is outstanding and who is accountable.`
            : "No upcoming service is scheduled. Create the first service to begin coordinating production, people and equipment."
        }
        actions={
          <>
            {canCreateService ? (
              <ButtonLink href="/services/new" variant="brass" size="sm">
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

      {nextService ? (
        <section className="overflow-hidden rounded-xl border border-forest-800 bg-forest-900 text-ivory-100 shadow-lift">
          <div className="grid grid-cols-1 gap-6 p-5 md:p-6 lg:grid-cols-[1.45fr_1fr] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-brass/40 bg-brass/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-label text-brass-300">
                  Next service
                </span>
                <span className="text-xs text-ivory-300/70">
                  {formatDate(nextService.startsAt, timeZone)} <span className="px-1 text-brass/60">·</span>{" "}
                  {formatTime(nextService.startsAt, timeZone)}
                </span>
              </div>
              <h2 className="mt-3 font-display text-[1.7rem] leading-tight text-ivory-50 md:text-[2.1rem]">
                {nextService.title}
              </h2>
              <p className="mt-1 text-sm text-ivory-300/75">
                {nextService.venue}
                {nextService.department ? ` · ${nextService.department.name}` : ""}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <StatusPill value={nextService.status} />
                <Badge tone="dark">{formatRelative(nextService.startsAt)}</Badge>
                {nextService.isDemo ? <Badge tone="brass">Demonstration data</Badge> : null}
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link
                  href={`/services/${nextService.id}`}
                  className="inline-flex items-center gap-2 rounded-md bg-brass px-3.5 py-2 text-xs font-semibold text-forest-950 transition-colors hover:bg-brass-400"
                >
                  Open service <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href={`/production?serviceId=${nextService.id}`}
                  className="inline-flex items-center gap-2 rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-ivory-100 transition-colors hover:bg-white/10"
                >
                  Production tasks
                </Link>
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
              <p className="text-[10px] font-semibold uppercase tracking-label text-ivory-300/60">
                Recorded readiness
              </p>
              {data.readiness?.score === null ? (
                <p className="mt-2 text-sm text-ivory-300/75">
                  Not measurable yet. Add tasks, assignments or equipment to this service.
                </p>
              ) : (
                <>
                  <div className="mt-1 flex items-end justify-between gap-3">
                    <p className="font-display text-4xl leading-none text-ivory-50">{data.readiness?.score}%</p>
                    <p className="text-right text-[11px] leading-snug text-ivory-300/65">
                      Tasks, team and equipment
                      <br />
                      recorded against this service
                    </p>
                  </div>
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-brass"
                      style={{ width: `${data.readiness?.score ?? 0}%` }}
                    />
                  </div>
                </>
              )}
              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center">
                <div>
                  <dt className="text-[10px] uppercase tracking-label text-ivory-300/55">Tasks</dt>
                  <dd className="mt-1 numeric text-sm text-ivory-100">
                    {data.readiness?.tasks.completed ?? 0}/{data.readiness?.tasks.total ?? 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-label text-ivory-300/55">Confirmed</dt>
                  <dd className="mt-1 numeric text-sm text-ivory-100">
                    {data.readiness?.team.confirmed ?? 0}/{data.readiness?.team.total ?? 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-label text-ivory-300/55">Equipment</dt>
                  <dd className="mt-1 numeric text-sm text-ivory-100">{data.readiness?.equipment.total ?? 0}</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      ) : (
        <Card className="mb-6">
          <EmptyState
            icon={<CalendarPlus className="h-5 w-5" />}
            title="No service is scheduled"
            description="Schedule the next gathering to coordinate production tasks, volunteers and equipment in one place."
            action={
              canCreateService ? (
                <ButtonLink href="/services/new" variant="brass" size="sm">
                  Create the first service
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label="Upcoming services"
          value={data.counts.upcomingServices}
          hint={nextService ? `Next ${formatRelative(nextService.startsAt)}` : "Nothing scheduled"}
          href="/services?scope=upcoming"
          actionLabel="Service calendar"
          icon={<CalendarPlus className="h-4 w-4" />}
        />
        <StatTile
          label="Open tasks"
          value={data.openTasks}
          hint={data.overdueTasks > 0 ? `${data.overdueTasks} past due` : "Nothing overdue"}
          tone={data.overdueTasks > 0 ? "caution" : "default"}
          href="/production"
          actionLabel="Production board"
          icon={<ListChecks className="h-4 w-4" />}
        />
        <StatTile
          label="Equipment attention"
          value={data.equipmentSummary.NEEDS_REPAIR + data.equipmentSummary.overdueCustody}
          hint={`${data.equipmentSummary.NEEDS_REPAIR} ${data.equipmentSummary.NEEDS_REPAIR === 1 ? "repair" : "repairs"} · ${data.equipmentSummary.overdueCustody} overdue custody`}
          tone={data.equipmentSummary.NEEDS_REPAIR + data.equipmentSummary.overdueCustody > 0 ? "critical" : "default"}
          href="/equipment?condition=NEEDS_REPAIR"
          actionLabel="Equipment register"
          icon={<Camera className="h-4 w-4" />}
        />
        <StatTile
          label="Media follow-up"
          value={data.mediaSummary.REVIEW + data.mediaSummary.APPROVED}
          hint={`${data.mediaSummary.REVIEW} in review · ${data.mediaSummary.APPROVED} awaiting publication`}
          tone={data.mediaSummary.REVIEW + data.mediaSummary.APPROVED > 0 ? "caution" : "default"}
          href="/media"
          actionLabel="Media library"
          icon={<Images className="h-4 w-4" />}
        />
        <StatTile
          label="Unconfirmed assignments"
          value={data.volunteers.unconfirmedAssignments}
          hint={`${data.volunteers.active} active volunteers`}
          tone={data.volunteers.unconfirmedAssignments > 0 ? "caution" : "default"}
          href="/volunteers"
          actionLabel="Team roster"
          icon={<Users className="h-4 w-4" />}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Attention required"
              description="Operational work that needs a person to act, derived from current records."
              action={
                <Badge tone={criticalCount > 0 ? "critical" : attentionCount > 0 ? "caution" : "positive"}>
                  {attentionCount === 0 ? "Clear" : `${attentionCount} open`}
                </Badge>
              }
            />
            <AttentionList items={data.attention} />
          </Card>

          {nextService ? (
            <Card>
              <CardHeader
                title="Next service readiness"
                description="Each line is a recorded condition, not an estimate."
                action={
                  <Link href={`/services/${nextService.id}`} className="link-strong text-xs">
                    Open service
                  </Link>
                }
              />
              <CardBody>
                <ReadinessChecklist
                  components={data.readiness?.components ?? []}
                  score={data.readiness?.score ?? null}
                />
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="Upcoming services"
              description="The next gatherings and their recorded preparation."
              action={
                <Link href="/services" className="link-strong text-xs">
                  All services
                </Link>
              }
            />
            {data.upcomingServices.length === 0 ? (
              <EmptyState
                icon={<CalendarPlus className="h-5 w-5" />}
                title="No upcoming services"
                description="Once a service is scheduled it appears here with its production, team and equipment state."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {data.upcomingServices.slice(0, 4).map((service) => {
                  const completed = service.tasks.filter((task) => task.status === "COMPLETED").length;
                  const total = service.tasks.length;
                  return (
                    <li key={service.id}>
                      <Link
                        href={`/services/${service.id}`}
                        className="group flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-ivory-100/60 md:flex-row md:items-center"
                      >
                        <div className="flex w-14 shrink-0 flex-col items-center rounded-md border border-line bg-ivory-100 py-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-label text-brass-700">
                            {new Intl.DateTimeFormat("en-GB", { month: "short", timeZone }).format(service.startsAt)}
                          </span>
                          <span className="font-display text-xl leading-none text-forest">
                            {new Intl.DateTimeFormat("en-GB", { day: "2-digit", timeZone }).format(service.startsAt)}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-base text-forest group-hover:underline group-hover:decoration-brass group-hover:underline-offset-4">
                              {service.title}
                            </span>
                            <StatusPill value={service.status} />
                          </div>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {formatTime(service.startsAt, timeZone)} · {service.venue} · {service.assignments.length}{" "}
                            volunteers · {service.equipment.length} equipment
                          </p>
                        </div>
                        <div className="w-full shrink-0 md:w-40">
                          <ProgressBar
                            value={total === 0 ? 0 : (completed / total) * 100}
                            label={total === 0 ? "No tasks" : `${completed}/${total} tasks`}
                            tone={total > 0 && completed === total ? "positive" : "brass"}
                          />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Media awaiting a decision"
              description="Originals, reviews and approved work not yet published."
              action={
                <Link href="/media" className="link-strong text-xs">
                  Library
                </Link>
              }
            />
            {data.mediaQueue.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-5 w-5" />}
                title="No media decisions pending"
                description="Every registered asset is published or archived."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {data.mediaQueue.map((asset) => (
                  <li key={asset.id} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/media/${asset.id}`} className="text-sm font-medium text-ink hover:underline">
                        {asset.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {asset.service?.title ?? "No service"} · updated {formatRelative(asset.updatedAt)}
                      </p>
                    </div>
                    <StatusPill value={asset.lifecycle} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Equipment accountability"
              action={
                <Link href="/equipment" className="link-strong text-xs">
                  Register
                </Link>
              }
            />
            <CardBody className="space-y-2.5 text-sm">
              <Row label="Good condition" value={data.equipmentSummary.GOOD} />
              <Row label="Fair condition" value={data.equipmentSummary.FAIR} />
              <Row label="Needs repair" value={data.equipmentSummary.NEEDS_REPAIR} tone="critical" />
              <Row label="Retired" value={data.equipmentSummary.RETIRED} />
              <div className="border-t border-line/70 pt-2.5">
                <Row label="Checked out" value={data.equipmentSummary.checkedOut} />
                <Row
                  label="Past return date"
                  value={data.equipmentSummary.overdueCustody}
                  tone={data.equipmentSummary.overdueCustody > 0 ? "critical" : "default"}
                />
              </div>
              {data.equipmentSummary.total === 0 ? (
                <p className="pt-1 text-xs text-ink-soft">
                  <Link href="/equipment/new" className="link-quiet">
                    Register the first equipment record
                  </Link>
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Team"
              action={
                <Link href="/volunteers" className="link-strong text-xs">
                  Roster
                </Link>
              }
            />
            <CardBody className="space-y-2.5 text-sm">
              <Row label="Active volunteers" value={data.volunteers.active} />
              <Row label="Available on call" value={data.volunteers.onCall} />
              <Row label="Upcoming assignments" value={data.volunteers.upcomingAssignments} />
              <Row
                label="Awaiting confirmation"
                value={data.volunteers.unconfirmedAssignments}
                tone={data.volunteers.unconfirmedAssignments > 0 ? "caution" : "default"}
              />
              {data.volunteers.unassignedUpcomingServices > 0 ? (
                <p className="flex items-start gap-2 rounded-md border border-caution/30 bg-caution/5 px-2.5 py-2 text-xs text-caution">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {data.volunteers.unassignedUpcomingServices} upcoming{" "}
                  {data.volunteers.unassignedUpcomingServices === 1 ? "service has" : "services have"} no team
                  assigned.
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Recently completed" description="Last 14 days of recorded work." />
            {data.recentCompletions.length === 0 ? (
              <EmptyState
                icon={<ShieldCheck className="h-5 w-5" />}
                title="No completed work recorded"
                description="Completed tasks, approvals, publications and archive filings appear here."
              />
            ) : (
              <CardBody>
                <ActivityFeed
                  events={data.recentCompletions.map((event) => ({
                    id: event.id,
                    actorName: event.actorName,
                    action: event.action,
                    summary: event.summary,
                    createdAt: event.createdAt,
                  }))}
                />
              </CardBody>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Recent activity"
              description="Institution-wide accountability record."
              action={
                <Link href="/reports" className="link-strong text-xs">
                  Reports
                </Link>
              }
            />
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

          <div className="grid grid-cols-2 gap-2 text-xs text-ink-soft">
            <Link
              href="/services"
              className="flex items-center gap-1.5 rounded-md border border-line/70 bg-ivory-50 px-2.5 py-2 hover:border-brass/60"
            >
              <ClipboardList className="h-3.5 w-3.5" /> {data.counts.services} services
            </Link>
            <Link
              href="/archive"
              className="flex items-center gap-1.5 rounded-md border border-line/70 bg-ivory-50 px-2.5 py-2 hover:border-brass/60"
            >
              <Clock className="h-3.5 w-3.5" /> {data.counts.archives} archive records
            </Link>
            <Link
              href="/equipment"
              className="flex items-center gap-1.5 rounded-md border border-line/70 bg-ivory-50 px-2.5 py-2 hover:border-brass/60"
            >
              <Video className="h-3.5 w-3.5" /> {data.counts.equipment} equipment
            </Link>
            <Link
              href="/media"
              className="flex items-center gap-1.5 rounded-md border border-line/70 bg-ivory-50 px-2.5 py-2 hover:border-brass/60"
            >
              <Wrench className="h-3.5 w-3.5" /> {data.counts.media} media assets
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

function Row({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "caution" | "critical";
}) {
  const toneClass = tone === "critical" ? "text-critical" : tone === "caution" ? "text-caution" : "text-ink";
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-muted">{label}</span>
      <span className={`numeric font-medium ${toneClass}`}>{value}</span>
    </div>
  );
}
