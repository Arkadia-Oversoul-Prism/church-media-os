import type { Metadata } from "next";
import Link from "next/link";
import type { ServiceStatus } from "@prisma/client";
import { CalendarDays, CalendarPlus, Search } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listServices } from "@/lib/domain/services";
import { prisma } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Services" };

const STATUSES: Array<ServiceStatus | "ALL"> = [
  "ALL",
  "PLANNED",
  "PREPARING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

export default async function ServicesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; scope?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "service.read")) return <AccessDenied />;

  const params = await searchParams;
  const status = (STATUSES.includes(params.status as ServiceStatus) ? params.status : "ALL") as
    | ServiceStatus
    | "ALL";
  const scope = (["upcoming", "past", "all"].includes(params.scope ?? "") ? params.scope : "upcoming") as
    | "upcoming"
    | "past"
    | "all";

  const now = new Date();
  const [services, upcomingCount, preparingCount, completedCount, assignedCount] = await Promise.all([
    listServices(ctx, { q: params.q?.trim(), status, scope }),
    prisma.service.count({ where: { institutionId: ctx.institution.id, startsAt: { gte: now }, status: { not: "CANCELLED" } } }),
    prisma.service.count({ where: { institutionId: ctx.institution.id, status: { in: ["PREPARING", "IN_PROGRESS"] } } }),
    prisma.service.count({
      where: { institutionId: ctx.institution.id, status: "COMPLETED", startsAt: { gte: new Date(now.getTime() - 30 * 86400000) } },
    }),
    prisma.service.count({
      where: { institutionId: ctx.institution.id, startsAt: { gte: now }, assignments: { some: {} } },
    }),
  ]);
  const timeZone = ctx.institution.timezone;

  return (
    <>
      <PageHeader
        eyebrow="Service calendar"
        title="Services"
        description="Every gathering the media department supports, with its production, volunteer and equipment readiness."
        actions={
          can(ctx.membership.role, "service.create") ? (
            <ButtonLink href="/services/new" variant="brass" size="sm">
              <CalendarPlus className="h-4 w-4" /> New service
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Upcoming services" value={upcomingCount} hint="Scheduled and not cancelled" href="/services?scope=upcoming" />
        <StatTile label="In preparation" value={preparingCount} tone={preparingCount > 0 ? "caution" : "default"} hint="Preparing or in progress" href="/services?status=PREPARING&scope=all" />
        <StatTile label="Team assigned" value={assignedCount} hint="Upcoming services with volunteers" href="/volunteers" />
        <StatTile label="Completed recently" value={completedCount} tone="positive" hint="Last 30 days" href="/services?scope=past" />
      </div>

      <form method="get" className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="eyebrow mb-1.5 block">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input id="q" name="q" defaultValue={params.q ?? ""} placeholder="Title or venue" className="pl-9" />
          </div>
        </div>
        <div className="md:w-40">
          <label htmlFor="status" className="eyebrow mb-1.5 block">
            Status
          </label>
          <Select id="status" name="status" defaultValue={status}>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All statuses" : value === "IN_PROGRESS" ? "In progress" : value.charAt(0) + value.slice(1).toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-40">
          <label htmlFor="scope" className="eyebrow mb-1.5 block">
            Period
          </label>
          <Select id="scope" name="scope" defaultValue={scope}>
            <option value="upcoming">Upcoming</option>
            <option value="past">Past</option>
            <option value="all">All time</option>
          </Select>
        </div>
        <button
          type="submit"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-forest px-4 text-sm font-medium text-ivory-50 hover:bg-forest-800"
        >
          Apply
        </button>
      </form>

      {services.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarDays className="h-5 w-5" />}
            title="No services match this view"
            description="Adjust the filters, or create a service to begin planning production."
            action={
              can(ctx.membership.role, "service.create") ? (
                <ButtonLink href="/services/new" variant="brass" size="sm">
                  Create a service
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-line/70 overflow-hidden">
          {services.map((service) => {
            const completed = service.tasks.filter((task) => task.status === "COMPLETED").length;
            const total = service.tasks.length;
            const readiness = total === 0 ? 0 : (completed / total) * 100;
            const start = new Date(service.startsAt);
            return (
              <Link
                key={service.id}
                href={`/services/${service.id}`}
                className="group flex flex-col gap-4 px-5 py-4 transition-colors hover:bg-ivory-100/60 md:flex-row md:items-center"
              >
                <div className="flex w-16 shrink-0 flex-col items-center rounded-lg border border-line bg-ivory-100 py-2">
                  <span className="text-[10px] font-semibold uppercase tracking-label text-brass-700">
                    {new Intl.DateTimeFormat("en-GB", { month: "short", timeZone }).format(start)}
                  </span>
                  <span className="font-display text-2xl leading-none text-forest">
                    {new Intl.DateTimeFormat("en-GB", { day: "2-digit", timeZone }).format(start)}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg text-forest group-hover:underline group-hover:decoration-brass group-hover:underline-offset-4">
                      {service.title}
                    </h3>
                    <StatusPill value={service.status} />
                    {service.isDemo ? <Badge tone="brass">Demo</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">
                    {formatDate(service.startsAt, timeZone)} · {formatTime(service.startsAt, timeZone)} ·{" "}
                    {service.venue}
                  </p>
                  <p className="mt-1 text-xs text-ink-soft">
                    {service.department?.name ?? "No department"} · {service._count.assignments} volunteers ·{" "}
                    {service._count.equipment} equipment · {service._count.media} media
                    {service._count.incidents > 0 ? ` · ${service._count.incidents} incidents` : ""}
                  </p>
                </div>

                <div className="w-full shrink-0 md:w-44">
                  <ProgressBar
                    value={readiness}
                    label={total === 0 ? "No tasks yet" : `${completed}/${total} tasks`}
                    tone={readiness === 100 && total > 0 ? "positive" : "brass"}
                  />
                </div>
              </Link>
            );
          })}
        </Card>
      )}
    </>
  );
}
