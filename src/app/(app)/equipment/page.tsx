import type { Metadata } from "next";
import Link from "next/link";
import type { CustodyStatus, EquipmentCondition } from "@prisma/client";
import { AlertTriangle, Plus, Search, Video } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { listEquipment, listOpenIncidents } from "@/lib/domain/equipment";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime, humanize } from "@/lib/format";
import { resolveIncidentFormAction } from "@/app/actions/equipment";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Equipment" };

const CONDITIONS: Array<EquipmentCondition | "ALL"> = ["ALL", "GOOD", "FAIR", "NEEDS_REPAIR", "RETIRED"];
const CUSTODY: Array<CustodyStatus | "ALL"> = ["ALL", "AVAILABLE", "CHECKED_OUT"];

export default async function EquipmentPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; condition?: string; custody?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "equipment.read")) return <AccessDenied />;

  const params = await searchParams;
  const condition = (CONDITIONS.includes(params.condition as EquipmentCondition) ? params.condition : "ALL") as
    | EquipmentCondition
    | "ALL";
  const custody = (CUSTODY.includes(params.custody as CustodyStatus) ? params.custody : "ALL") as
    | CustodyStatus
    | "ALL";

  const [equipment, conditionCounts, incidents] = await Promise.all([
    listEquipment(ctx, { q: params.q?.trim(), condition, custody }),
    prisma.equipment.groupBy({
      by: ["condition"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    listOpenIncidents(ctx),
  ]);
  const canResolveIncident = can(ctx.membership.role, "incident.resolve");

  const countOf = (key: EquipmentCondition) =>
    conditionCounts.find((row) => row.condition === key)?._count._all ?? 0;
  const checkedOut = equipment.filter((item) => item.custodyStatus === "CHECKED_OUT").length;

  return (
    <>
      <PageHeader
        eyebrow="Equipment stewardship"
        title="Equipment"
        description="Every camera, console and cable the department is responsible for, with its custody, maintenance and incident history."
        actions={
          can(ctx.membership.role, "equipment.create") ? (
            <ButtonLink href="/equipment/new" variant="brass" size="sm">
              <Plus className="h-4 w-4" /> Register equipment
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-6">
        <StatTile label="In service" value={countOf("GOOD") + countOf("FAIR")} hint="Good or fair condition" />
        <StatTile label="Needs repair" value={countOf("NEEDS_REPAIR")} tone={countOf("NEEDS_REPAIR") > 0 ? "critical" : "default"} />
        <StatTile label="Retired" value={countOf("RETIRED")} />
        <StatTile label="Checked out" value={checkedOut} hint="Currently in someone's custody" />
        <StatTile label="Total records" value={equipment.length} hint={condition === "ALL" && custody === "ALL" ? "All equipment" : "Matching filters"} />
        <StatTile
          label="Open incidents"
          value={incidents.length}
          tone={incidents.length > 0 ? "critical" : "default"}
          hint="Unresolved equipment incidents"
          href="#incidents"
        />
      </div>

      <form method="get" className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="eyebrow mb-1.5 block">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input id="q" name="q" defaultValue={params.q ?? ""} placeholder="Name, asset tag, serial or brand" className="pl-9" />
          </div>
        </div>
        <div className="md:w-40">
          <label htmlFor="condition" className="eyebrow mb-1.5 block">
            Condition
          </label>
          <Select id="condition" name="condition" defaultValue={condition}>
            {CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All conditions" : humanize(value)}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-40">
          <label htmlFor="custody" className="eyebrow mb-1.5 block">
            Custody
          </label>
          <Select id="custody" name="custody" defaultValue={custody}>
            {CUSTODY.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All custody" : humanize(value)}
              </option>
            ))}
          </Select>
        </div>
        <button
          type="submit"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-forest px-4 text-sm font-medium text-ivory-50 hover:bg-forest-800"
        >
          Apply
        </button>
      </form>

      {equipment.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Video className="h-5 w-5" />}
            title="No equipment records"
            description="Register cameras, audio desks, computers and streaming gear so custody and maintenance are tracked."
            action={
              can(ctx.membership.role, "equipment.create") ? (
                <ButtonLink href="/equipment/new" variant="brass" size="sm">
                  Register the first item
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-line/70 overflow-hidden">
          {equipment.map((item) => {
            const openCustody = item.custody[0];
            return (
              <Link
                key={item.id}
                href={`/equipment/${item.id}`}
                className="group flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-ivory-100/60 md:flex-row md:items-center"
              >
                <div className="w-28 shrink-0">
                  <span className="rounded-md border border-line bg-ivory-100 px-2 py-1 font-mono text-[11px] text-ink-muted">
                    {item.assetTag}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg text-forest group-hover:underline group-hover:decoration-brass group-hover:underline-offset-4">
                      {item.name}
                    </h3>
                    {item.isDemo ? <Badge tone="brass">Demo</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {item.category}
                    {item.brand ? ` · ${item.brand}` : ""}
                    {item.model ? ` ${item.model}` : ""}
                    {item.serialNumber ? ` · SN ${item.serialNumber}` : ""}
                    {item.department ? ` · ${item.department.name}` : ""}
                  </p>
                  {openCustody ? (
                    <p
                      className={`mt-1 text-xs ${
                        openCustody.dueAt && openCustody.dueAt < new Date() ? "font-medium text-critical" : "text-info"
                      }`}
                    >
                      With {openCustody.holderName ?? openCustody.checkedOutBy.displayName}
                      {openCustody.service ? ` · ${openCustody.service.title}` : ""}
                      {openCustody.dueAt
                        ? ` · ${openCustody.dueAt < new Date() ? "return overdue" : "due"} ${formatDateTime(openCustody.dueAt, ctx.institution.timezone)}`
                        : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusPill value={item.condition} />
                  {item.condition === "RETIRED" ? (
                    <Badge tone="neutral">Not in service</Badge>
                  ) : (
                    <StatusPill value={item.custodyStatus} />
                  )}
                </div>
              </Link>
            );
          })}
        </Card>
      )}

      <Card className="mt-6 scroll-mt-24" >
        <div id="incidents" />
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 px-5 py-4">
          <div>
            <h2 className="font-display text-lg text-forest">Incident register</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Open faults and damage reports. Resolving an incident records the decision and keeps the asset history.
            </p>
          </div>
          <span className="numeric rounded-full bg-ivory-200/70 px-2.5 py-0.5 text-xs font-medium text-ink-muted">
            {incidents.length} open
          </span>
        </div>
        {incidents.length === 0 ? (
          <EmptyState
            icon={<AlertTriangle className="h-5 w-5" />}
            title="No open incidents"
            description="Incidents reported against equipment or services appear here until resolved."
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {incidents.map((incident) => (
              <li key={incident.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-ink">{incident.title}</p>
                      <StatusPill value={incident.severity} />
                      <StatusPill value={incident.status} />
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {formatDateTime(incident.occurredAt, ctx.institution.timezone)} · reported by{" "}
                      {incident.reportedBy.displayName}
                      {incident.equipment ? (
                        <>
                          {" · "}
                          <Link href={`/equipment/${incident.equipment.id}`} className="link-quiet">
                            {incident.equipment.name} ({incident.equipment.assetTag})
                          </Link>
                        </>
                      ) : null}
                      {incident.service ? (
                        <>
                          {" · "}
                          <Link href={`/services/${incident.service.id}`} className="link-quiet">
                            {incident.service.title}
                          </Link>
                        </>
                      ) : null}
                    </p>
                    <p className="mt-1 text-xs text-ink-soft">{incident.description}</p>
                  </div>
                  {canResolveIncident ? (
                    <details className="w-full max-w-sm">
                      <summary className="cursor-pointer text-xs font-medium text-forest underline decoration-brass underline-offset-4">
                        Record a decision
                      </summary>
                      <form action={resolveIncidentFormAction} className="mt-3 space-y-2 rounded-md border border-line bg-ivory-50 p-3">
                        <input type="hidden" name="incidentId" value={incident.id} />
                        <label className="block text-xs font-medium text-ink-muted" htmlFor={`status-${incident.id}`}>
                          Status
                        </label>
                        <select id={`status-${incident.id}`} name="status" defaultValue="RESOLVED" className="input">
                          <option value="INVESTIGATING">Investigating</option>
                          <option value="RESOLVED">Resolved</option>
                        </select>
                        <label className="block text-xs font-medium text-ink-muted" htmlFor={`notes-${incident.id}`}>
                          Resolution notes
                        </label>
                        <input id={`notes-${incident.id}`} name="resolutionNotes" className="input" placeholder="Battery replaced and retested" />
                        <button type="submit" className="w-full rounded-md bg-forest px-3 py-2 text-xs font-medium text-ivory-50 hover:bg-forest-800">
                          Save incident
                        </button>
                      </form>
                    </details>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-6">
        <CardBody className="text-xs text-ink-muted">
          Custody history is never overwritten: checking equipment out and back in appends a record instead of editing
          the previous one.
        </CardBody>
      </Card>
    </>
  );
}
