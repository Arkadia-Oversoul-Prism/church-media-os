import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getOperationalReports } from "@/lib/domain/reports";
import { formatDate } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Reports" };

const RANGES = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "12 months" },
];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "report.read")) return <AccessDenied />;

  const params = await searchParams;
  const days = [30, 90, 365].includes(Number(params.days)) ? Number(params.days) : 90;
  const report = await getOperationalReports(ctx, days);
  const timeZone = ctx.institution.timezone;
  const conditionTotal = report.equipment.conditions.reduce((sum, row) => sum + row.count, 0);
  const lifecycleTotal = report.media.lifecycle.reduce((sum, row) => sum + row.count, 0);

  return (
    <>
      <PageHeader
        eyebrow={`Operational reports · ${formatDate(report.window.from, timeZone)} to ${formatDate(report.window.to, timeZone)}`}
        title="Reports"
        description="Every figure below is computed from persisted institutional records for the selected window."
        actions={
          <div className="flex gap-1 rounded-lg border border-line bg-white p-1">
            {RANGES.map((range) => (
              <Link
                key={range.days}
                href={`/reports?days=${range.days}`}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                  days === range.days ? "bg-midnight text-ivory-50" : "text-ink-muted hover:bg-ivory-100"
                }`}
              >
                {range.label}
              </Link>
            ))}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile label="Services" value={report.serviceSummary.count} hint={`${report.serviceSummary.completedServices} completed`} />
        <StatTile
          label="Production completion"
          value={report.serviceSummary.completionRate === null ? "—" : `${report.serviceSummary.completionRate}%`}
          hint={`${report.serviceSummary.completedTasks}/${report.serviceSummary.totalTasks} tasks`}
        />
        <StatTile
          label="Open incidents"
          value={report.incidents.open}
          hint={`${report.incidents.total} reported in window`}
          tone={report.incidents.open > 0 ? "critical" : "default"}
        />
        <StatTile label="Active volunteers" value={report.volunteers.active} hint={`${report.volunteers.participating} served in window`} />
        <StatTile
          label="Media approved"
          value={report.media.approved}
          hint={`${report.media.published} published in window`}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Service production completion" description="Tasks completed per service in the window." />
          {report.services.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="No services in this window"
              description="Choose a wider range or schedule services to see completion data."
            />
          ) : (
            <ul className="divide-y divide-line/70">
              {report.services.map((service) => (
                <li key={service.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/services/${service.id}`} className="text-sm font-medium text-ink hover:underline">
                      {service.title}
                    </Link>
                    <StatusPill value={service.status} />
                  </div>
                  <p className="mb-2 mt-0.5 text-xs text-ink-muted">
                    {formatDate(service.startsAt, timeZone)} · {service.volunteers} volunteers · {service.equipment} equipment
                  </p>
                  <ProgressBar
                    value={service.completionRate ?? 0}
                    label={service.completionRate === null ? "No tasks" : `${service.completedTasks}/${service.totalTasks} tasks · ${service.completionRate}%`}
                    tone={service.completionRate === 100 ? "positive" : "gold"}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Equipment condition" description="Current state of all registered equipment." />
          <CardBody className="space-y-3">
            {report.equipment.conditions.length === 0 ? (
              <p className="text-sm text-ink-muted">No equipment registered yet.</p>
            ) : (
              report.equipment.conditions.map((row) => (
                <div key={row.condition}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-ink-muted">{row.condition.replaceAll("_", " ").toLowerCase()}</span>
                    <span className="font-medium text-ink">{row.count}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-ivory-200">
                    <div
                      className={`h-full rounded-full ${
                        row.condition === "NEEDS_REPAIR" ? "bg-critical" : row.condition === "RETIRED" ? "bg-ink-soft" : "bg-gold"
                      }`}
                      style={{ width: `${conditionTotal === 0 ? 0 : (row.count / conditionTotal) * 100}%` }}
                    />
                  </div>
                </div>
              ))
            )}
            <div className="mt-4 border-t border-line/70 pt-3">
              <p className="eyebrow mb-2">Custody</p>
              {report.equipment.custody.length === 0 ? (
                <p className="text-sm text-ink-muted">No custody data.</p>
              ) : (
                report.equipment.custody.map((row) => (
                  <div key={row.status} className="flex items-center justify-between py-0.5 text-sm">
                    <span className="text-ink-muted">{row.status.replaceAll("_", " ").toLowerCase()}</span>
                    <span className="font-medium text-ink">{row.count}</span>
                  </div>
                ))
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Equipment incidents" description="Reported faults by severity and asset." />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-4 gap-2">
              {(["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const).map((severity) => (
                <div key={severity} className="rounded-lg border border-line bg-ivory-100 px-2 py-2 text-center">
                  <p className="text-[10px] uppercase tracking-label text-ink-soft">{severity.toLowerCase()}</p>
                  <p className="font-display text-lg text-midnight">{report.incidents.bySeverity[severity] ?? 0}</p>
                </div>
              ))}
            </div>
            {report.incidents.byEquipment.length > 0 ? (
              <div>
                <p className="eyebrow mb-2">Most affected assets</p>
                <ul className="space-y-1.5">
                  {report.incidents.byEquipment.map((row) => (
                    <li key={row.assetTag} className="flex items-center justify-between text-sm">
                      <span className="text-ink-muted">
                        {row.name} <span className="font-mono text-[11px] text-ink-soft">{row.assetTag}</span>
                      </span>
                      <span className="font-medium text-ink">{row.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <p className="eyebrow mb-2">Recent incidents</p>
              {report.incidents.recent.length === 0 ? (
                <p className="text-sm text-ink-muted">No incidents in this window.</p>
              ) : (
                <ul className="divide-y divide-line/70">
                  {report.incidents.recent.map((incident) => (
                    <li key={incident.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <p className="text-sm text-ink">{incident.title}</p>
                        <p className="text-xs text-ink-muted">
                          {formatDate(incident.occurredAt, timeZone)}
                          {incident.equipment ? ` · ${incident.equipment.name}` : ""}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <StatusPill value={incident.severity} />
                        <StatusPill value={incident.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Volunteer participation" description={`${report.volunteers.trainingCompleted} training records completed in window.`} />
          {report.volunteers.participation.length === 0 ? (
            <EmptyState title="No assignments in this window" description="Assign volunteers to services to see participation." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-left text-[11px] uppercase tracking-label text-ink-soft">
                    <th className="px-5 py-2 font-medium">Volunteer</th>
                    <th className="px-2 py-2 text-right font-medium">Assignments</th>
                    <th className="px-2 py-2 text-right font-medium">Confirmed</th>
                    <th className="px-5 py-2 text-right font-medium">Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {report.volunteers.participation.map((row) => (
                    <tr key={row.id} className="border-b border-line/50 last:border-0">
                      <td className="px-5 py-2">
                        <Link href={`/volunteers/${row.id}`} className="text-ink hover:underline">
                          {row.name}
                        </Link>
                        <p className="text-[11px] text-ink-soft">{row.positions.join(", ")}</p>
                      </td>
                      <td className="px-2 py-2 text-right text-ink">{row.assignments}</td>
                      <td className="px-2 py-2 text-right text-ink">{row.confirmed}</td>
                      <td className="px-5 py-2 text-right text-ink">{row.completed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Media approval and publishing" description="Lifecycle distribution across the whole library, with window activity." />
          <CardBody className="grid gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <p className="eyebrow">Lifecycle</p>
              {report.media.lifecycle.length === 0 ? (
                <p className="text-sm text-ink-muted">No media registered yet.</p>
              ) : (
                report.media.lifecycle.map((row) => (
                  <div key={row.lifecycle}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-ink-muted">{row.lifecycle.toLowerCase()}</span>
                      <span className="font-medium text-ink">{row.count}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ivory-200">
                      <div
                        className="h-full rounded-full bg-gold"
                        style={{ width: `${lifecycleTotal === 0 ? 0 : (row.count / lifecycleTotal) * 100}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-3">
              <p className="eyebrow">Publishing status</p>
              {report.media.publishing.length === 0 ? (
                <p className="text-sm text-ink-muted">No publishing records.</p>
              ) : (
                report.media.publishing.map((row) => (
                  <div key={row.status} className="flex items-center justify-between text-sm">
                    <span className="text-ink-muted">{row.status.toLowerCase()}</span>
                    <span className="font-medium text-ink">{row.count}</span>
                  </div>
                ))
              )}
              <div className="border-t border-line/70 pt-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">Approved in window</span>
                  <span className="font-medium text-ink">{report.media.approved}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">Published in window</span>
                  <span className="font-medium text-ink">{report.media.published}</span>
                </div>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
