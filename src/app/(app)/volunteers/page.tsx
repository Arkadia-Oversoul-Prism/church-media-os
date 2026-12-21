import { humanize } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import type { Availability } from "@prisma/client";
import { Plus, Search, Users } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { listVolunteers } from "@/lib/domain/volunteers";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Volunteers" };

const AVAILABILITIES: Array<Availability | "ALL"> = ["ALL", "WEEKLY", "BIWEEKLY", "MONTHLY", "ON_CALL", "UNAVAILABLE"];

export default async function VolunteersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; departmentId?: string; active?: string; availability?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "volunteer.read")) return <AccessDenied />;

  const params = await searchParams;
  const availability = (AVAILABILITIES.includes(params.availability as Availability)
    ? params.availability
    : "ALL") as Availability | "ALL";
  const active = (["active", "inactive", "all"].includes(params.active ?? "") ? params.active : "active") as
    | "active"
    | "inactive"
    | "all";

  const [volunteers, departments, availabilityCounts, trainingInProgress, upcomingAssignments] = await Promise.all([
    listVolunteers(ctx, { q: params.q?.trim(), departmentId: params.departmentId, availability, active }),
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.volunteerProfile.groupBy({
      by: ["availability"],
      where: { institutionId: ctx.institution.id, isActive: true },
      _count: { _all: true },
    }),
    prisma.trainingRecord.count({
      where: { institutionId: ctx.institution.id, status: { in: ["PLANNED", "IN_PROGRESS"] } },
    }),
    prisma.serviceAssignment.count({
      where: { institutionId: ctx.institution.id, service: { startsAt: { gte: new Date() } } },
    }),
  ]);
  const onCall = availabilityCounts.find((row) => row.availability === "ON_CALL")?._count._all ?? 0;
  const unavailable = availabilityCounts.find((row) => row.availability === "UNAVAILABLE")?._count._all ?? 0;

  const canSeeContact = can(ctx.membership.role, "volunteer.update");

  return (
    <>
      <PageHeader
        eyebrow="People"
        title="Volunteers"
        description="The media team's skills, availability, training and service assignments."
        actions={
          can(ctx.membership.role, "volunteer.create") ? (
            <ButtonLink href="/volunteers/new" variant="brass" size="sm">
              <Plus className="h-4 w-4" /> Add volunteer
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Volunteers in view" value={volunteers.length} hint={active === "active" ? "Active roster" : "Matching filters"} />
        <StatTile label="On call" value={onCall} hint={`${unavailable} marked unavailable`} />
        <StatTile label="Training in progress" value={trainingInProgress} hint="Planned or in progress" tone={trainingInProgress > 0 ? "caution" : "default"} />
        <StatTile label="Upcoming assignments" value={upcomingAssignments} hint="Across future services" />
      </div>

      <form method="get" className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="eyebrow mb-1.5 block">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input id="q" name="q" defaultValue={params.q ?? ""} placeholder="Name, email or phone" className="pl-9" />
          </div>
        </div>
        <div className="md:w-44">
          <label htmlFor="departmentId" className="eyebrow mb-1.5 block">
            Department
          </label>
          <Select id="departmentId" name="departmentId" defaultValue={params.departmentId ?? ""}>
            <option value="">All departments</option>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-36">
          <label htmlFor="availability" className="eyebrow mb-1.5 block">
            Availability
          </label>
          <Select id="availability" name="availability" defaultValue={availability}>
            {AVAILABILITIES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "Any" : humanize(value)}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-36">
          <label htmlFor="active" className="eyebrow mb-1.5 block">
            Status
          </label>
          <Select id="active" name="active" defaultValue={active}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </Select>
        </div>
        <button
          type="submit"
          className="inline-flex h-10 items-center justify-center rounded-md bg-forest px-4 text-sm font-medium text-ivory-50 hover:bg-forest-800"
        >
          Apply
        </button>
      </form>

      {volunteers.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="No volunteers match this view"
            description="Add the people who serve on the media team so they can be assigned to services and tasks."
            action={
              can(ctx.membership.role, "volunteer.create") ? (
                <ButtonLink href="/volunteers/new" variant="brass" size="sm">
                  Add the first volunteer
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {volunteers.map((volunteer) => (
            <Link
              key={volunteer.id}
              href={`/volunteers/${volunteer.id}`}
              className="card group flex flex-col gap-3 p-4 transition-colors hover:border-brass/60"
            >
              <div className="flex items-start gap-3">
                <Avatar name={volunteer.fullName} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-display text-lg text-forest group-hover:underline group-hover:decoration-brass group-hover:underline-offset-4">
                      {volunteer.fullName}
                    </h3>
                    {volunteer.isDemo ? <Badge tone="brass">Demo</Badge> : null}
                  </div>
                  <p className="text-xs text-ink-muted">
                    {volunteer.department?.name ?? "No department"} · {humanize(volunteer.experienceLevel)}
                  </p>
                  {canSeeContact && volunteer.email ? (
                    <p className="mt-1 break-all text-xs text-ink-soft">{volunteer.email}</p>
                  ) : null}
                  {canSeeContact && volunteer.phone ? (
                    <p className="break-all text-xs text-ink-soft">{volunteer.phone}</p>
                  ) : null}
                </div>
                <span
                  className={`mt-1 h-2 w-2 rounded-full ${volunteer.isActive ? "bg-positive" : "bg-ink-soft/50"}`}
                  title={volunteer.isActive ? "Active" : "Inactive"}
                  role="img"
                  aria-label={volunteer.isActive ? "Active" : "Inactive"}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill value={volunteer.availability} />
                {volunteer.skills.slice(0, 3).map((skill) => (
                  <span key={skill.id} className="rounded-full border border-line bg-ivory-100 px-2 py-0.5 text-[11px] text-ink-muted">
                    {skill.name}
                  </span>
                ))}
                {volunteer.skills.length > 3 ? (
                  <span className="text-[11px] text-ink-soft">+{volunteer.skills.length - 3}</span>
                ) : null}
              </div>

              <p className="mt-auto text-[11px] text-ink-soft">
                {volunteer._count.assignments} assignment{volunteer._count.assignments === 1 ? "" : "s"} ·{" "}
                {volunteer._count.training} training record{volunteer._count.training === 1 ? "" : "s"}
              </p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
