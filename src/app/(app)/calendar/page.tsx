import type { Metadata } from "next";
import type { EditorialChannel, EditorialStatus } from "@prisma/client";
import { CalendarDays, Eye, Megaphone, ShieldCheck } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listEditorialOptions, listEditorialWindow, listUnscheduledEntries } from "@/lib/domain/editorial";
import { addDays, dayKeyInZone } from "@/lib/domain/editorial-window";
import { formatDate, formatTime, humanize } from "@/lib/format";
import {
  cancelEditorialEntryAction,
  createEditorialEntryAction,
  publishEditorialEntryAction,
  scheduleEditorialEntryAction,
  unscheduleEditorialEntryAction,
  updateEditorialEntryAction,
} from "@/app/actions/editorial";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Editorial calendar" };

const CHANNELS: EditorialChannel[] = ["WEBSITE", "YOUTUBE", "SOCIAL", "NEWSLETTER", "BROADCAST"];
const STATUSES: Array<EditorialStatus | "ALL"> = ["ALL", "PLANNED", "SCHEDULED", "PUBLISHED", "CANCELLED"];

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; status?: string; channel?: string; departmentId?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "calendar.read")) return <AccessDenied />;

  const params = await searchParams;
  const status = (STATUSES.includes(params.status as EditorialStatus) ? params.status : "ALL") as
    | EditorialStatus
    | "ALL";
  const channel = (CHANNELS.includes(params.channel as EditorialChannel) ? params.channel : "ALL") as
    | EditorialChannel
    | "ALL";

  const timeZone = ctx.institution.timezone;
  const [{ window, entries }, unscheduled, options] = await Promise.all([
    listEditorialWindow(ctx, {
      from: params.from,
      to: params.to,
      status,
      channel,
      departmentId: params.departmentId || undefined,
    }),
    listUnscheduledEntries(ctx),
    listEditorialOptions(ctx),
  ]);

  const canManage = can(ctx.membership.role, "calendar.manage");
  const canPublish = can(ctx.membership.role, "calendar.publish");
  const defaultSlotDay = addDays(dayKeyInZone(new Date(), timeZone), 1);

  const grouped = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (!entry.scheduledFor) continue;
    const key = dayKeyInZone(new Date(entry.scheduledFor), timeZone);
    grouped.set(key, [...(grouped.get(key) ?? []), entry]);
  }
  const days = [...grouped.keys()].sort();

  const scheduledCount = entries.filter((entry) => entry.status === "SCHEDULED").length;
  const publishedCount = entries.filter((entry) => entry.status === "PUBLISHED").length;
  const awaitingApproval = entries.filter(
    (entry) => entry.status === "SCHEDULED" && entry.mediaAsset && entry.mediaAsset.lifecycle !== "APPROVED",
  ).length;
  const prevWindowStart = addDays(window.fromDay, -window.days);
  const nextWindowStart = addDays(window.fromDay, window.days);

  return (
    <>
      <PageHeader
        eyebrow="Editorial calendar"
        title="Editorial calendar"
        description="What will be published, on which channel and when. A slot is only granted to an approved media record, and every scheduling decision is recorded."
        actions={
          <>
            <a
              className="btn btn-secondary btn-sm"
              href={`/calendar?from=${prevWindowStart}&to=${addDays(prevWindowStart, window.days - 1)}`}
            >
              Previous
            </a>
            <a
              className="btn btn-secondary btn-sm"
              href={`/calendar?from=${nextWindowStart}&to=${addDays(nextWindowStart, window.days - 1)}`}
            >
              Next
            </a>
            <a className="btn btn-secondary btn-sm" href="/calendar">
              Today
            </a>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile
          label="Window"
          value={`${window.days} days`}
          hint={`${formatDate(window.from, timeZone)} → ${formatDate(new Date(window.to.getTime() - 1), timeZone)}`}
        />
        <StatTile label="Scheduled" value={scheduledCount} hint="Slots held in this window" />
        <StatTile label="Published" value={publishedCount} hint="Recorded publication in this window" />
        <StatTile
          label="Awaiting approval"
          value={awaitingApproval}
          tone={awaitingApproval > 0 ? "critical" : "default"}
          hint="Scheduled against a record that is no longer approved"
        />
      </div>

      <form method="get" className="mb-5 flex flex-wrap items-end gap-3">
        <Field label="Status" htmlFor="status">
          <Select id="status" name="status" defaultValue={status}>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All statuses" : humanize(value)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Channel" htmlFor="channel">
          <Select id="channel" name="channel" defaultValue={channel}>
            <option value="ALL">All channels</option>
            {CHANNELS.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Department" htmlFor="departmentId">
          <Select id="departmentId" name="departmentId" defaultValue={params.departmentId ?? ""}>
            <option value="">All departments</option>
            {options.departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </Select>
        </Field>
        <input type="hidden" name="from" value={window.fromDay} />
        <input type="hidden" name="to" value={window.toDay} />
        <button className="btn btn-secondary btn-sm" type="submit">
          Apply filters
        </button>
      </form>

      {canManage ? (
        <Card className="mb-5">
          <CardHeader
            title="Plan a publication"
            description="Planning records intent. A slot is granted later, and only once any linked media record is approved."
          />
          <CardBody>
            <ActionForm
              action={createEditorialEntryAction}
              submitLabel="Add to calendar"
              pendingLabel="Adding…"
              variant="brass"
              resetOnSuccess
              compact
            >
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Field label="Working title" htmlFor="title" required className="md:col-span-2">
                  <Input id="title" name="title" placeholder="Sunday recap — 8 March" required />
                </Field>
                <Field label="Channel" htmlFor="channel-new" required>
                  <Select id="channel-new" name="channel" defaultValue="SOCIAL">
                    {CHANNELS.map((value) => (
                      <option key={value} value={value}>
                        {humanize(value)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Department" htmlFor="departmentId-new">
                  <Select id="departmentId-new" name="departmentId" defaultValue={ctx.membership.departmentId ?? ""}>
                    <option value="">No department</option>
                    {options.departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Owner" htmlFor="ownerMembershipId">
                  <Select id="ownerMembershipId" name="ownerMembershipId" defaultValue="">
                    <option value="">Unassigned</option>
                    {options.memberships.map((membership) => (
                      <option key={membership.id} value={membership.id}>
                        {membership.user.displayName}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Linked media record" htmlFor="mediaAssetId" hint="Only approved records can be linked.">
                  <Select id="mediaAssetId" name="mediaAssetId" defaultValue="">
                    <option value="">None</option>
                    {options.assets.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.title}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Service" htmlFor="serviceId">
                  <Select id="serviceId" name="serviceId" defaultValue="">
                    <option value="">No service</option>
                    {options.services.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.title}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Brief" htmlFor="brief" className="md:col-span-3">
                  <Textarea id="brief" name="brief" placeholder="Angle, caption direction, who signs off…" />
                </Field>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      <div className="space-y-5">
        {days.length === 0 ? (
          <Card>
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title="No scheduled publications in this window"
              description="Plan an entry below and give it a slot. Entries without a slot stay in the planning list."
            />
          </Card>
        ) : null}

        {days.map((day) => (
          <Card key={day}>
            <CardHeader
              title={formatDate(new Date(`${day}T12:00:00.000Z`), "UTC")}
              description={`${grouped.get(day)?.length ?? 0} publication(s)`}
            />
            <CardBody className="space-y-4">
              {(grouped.get(day) ?? []).map((entry) => (
                <div key={entry.id} className="rounded-lg border border-line/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display text-base text-forest">{entry.title}</p>
                        <StatusPill value={entry.status} />
                        <span className="text-xs text-ink-soft">{humanize(entry.channel)}</span>
                        {entry.scheduledFor ? (
                          <span className="text-xs text-ink-muted">{formatTime(entry.scheduledFor, timeZone)}</span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-ink-muted">
                        {entry.ownerMembership ? entry.ownerMembership.user.displayName : "Unassigned"}
                        {entry.department ? ` · ${entry.department.name}` : ""}
                        {entry.service ? ` · ${entry.service.title}` : ""}
                      </p>
                      {entry.brief ? <p className="mt-1 text-sm text-ink-soft">{entry.brief}</p> : null}
                      {entry.mediaAsset ? (
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {entry.mediaAsset.title}
                          <StatusPill value={entry.mediaAsset.lifecycle} />
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-ink-soft">No linked media record</p>
                      )}
                      {entry.decisionNote ? <p className="mt-1 text-xs text-ink-soft">Note: {entry.decisionNote}</p> : null}
                    </div>

                    <div className="flex flex-col items-stretch gap-2">
                      {canPublish && entry.status === "SCHEDULED" ? (
                        <ActionForm
                          action={publishEditorialEntryAction}
                          submitLabel="Mark published"
                          pendingLabel="Recording…"
                          size="sm"
                          compact
                        >
                          <input type="hidden" name="entryId" value={entry.id} />
                        </ActionForm>
                      ) : null}
                      {canManage && entry.status === "SCHEDULED" ? (
                        <ActionForm
                          action={unscheduleEditorialEntryAction}
                          submitLabel="Return to planning"
                          pendingLabel="Updating…"
                          variant="secondary"
                          size="sm"
                          compact
                        >
                          <input type="hidden" name="entryId" value={entry.id} />
                        </ActionForm>
                      ) : null}
                    </div>
                  </div>

                  {canManage ? (
                    <div className="mt-3 grid grid-cols-1 gap-3 border-t border-line/60 pt-3 md:grid-cols-2">
                      <ActionForm
                        action={scheduleEditorialEntryAction}
                        submitLabel={entry.status === "SCHEDULED" ? "Reschedule" : "Give it a slot"}
                        pendingLabel="Scheduling…"
                        variant="secondary"
                        size="sm"
                        compact
                      >
                        <input type="hidden" name="entryId" value={entry.id} />
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Date" htmlFor={`date-${entry.id}`}>
                            <Input
                              id={`date-${entry.id}`}
                              name="date"
                              type="date"
                              defaultValue={
                                entry.scheduledFor
                                  ? dayKeyInZone(new Date(entry.scheduledFor), timeZone)
                                  : defaultSlotDay
                              }
                              required
                            />
                          </Field>
                          <Field label="Time" htmlFor={`time-${entry.id}`}>
                            <Input
                              id={`time-${entry.id}`}
                              name="time"
                              type="time"
                              defaultValue={entry.scheduledFor ? formatTime(entry.scheduledFor, timeZone) : "09:00"}
                              required
                            />
                          </Field>
                        </div>
                      </ActionForm>

                      <ActionForm
                        action={cancelEditorialEntryAction}
                        submitLabel="Cancel entry"
                        pendingLabel="Cancelling…"
                        variant="danger"
                        size="sm"
                        compact
                      >
                        <input type="hidden" name="entryId" value={entry.id} />
                        <Field
                          label="Cancellation reason"
                          htmlFor={`reason-${entry.id}`}
                          hint="At least 10 characters; kept in the audit trail."
                        >
                          <Input
                            id={`reason-${entry.id}`}
                            name="reason"
                            placeholder="Superseded by the new service format"
                            required
                          />
                        </Field>
                      </ActionForm>
                    </div>
                  ) : null}
                </div>
              ))}
            </CardBody>
          </Card>
        ))}
      </div>

      <Card className="mt-5">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Eye className="h-4 w-4" /> Planning — no slot yet
            </span>
          }
          description="Planned work waits here until it is approved and given a publication slot."
        />
        <CardBody>
          {unscheduled.length === 0 ? (
            <p className="text-sm text-ink-muted">Nothing is waiting for a slot.</p>
          ) : (
            <ul className="space-y-3">
              {unscheduled.map((entry) => (
                <li key={entry.id} className="rounded-lg border border-line/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-forest">{entry.title}</p>
                        <StatusPill value={entry.status} />
                        <span className="text-xs text-ink-soft">{humanize(entry.channel)}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {entry.ownerMembership ? entry.ownerMembership.user.displayName : "Unassigned"}
                        {entry.mediaAsset ? ` · ${entry.mediaAsset.title} (${humanize(entry.mediaAsset.lifecycle)})` : ""}
                      </p>
                    </div>
                  </div>
                  {canManage ? (
                    <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                      <ActionForm
                        action={scheduleEditorialEntryAction}
                        submitLabel="Give it a slot"
                        pendingLabel="Scheduling…"
                        variant="secondary"
                        size="sm"
                        compact
                      >
                        <input type="hidden" name="entryId" value={entry.id} />
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Date" htmlFor={`u-date-${entry.id}`}>
                            <Input id={`u-date-${entry.id}`} name="date" type="date" defaultValue={defaultSlotDay} required />
                          </Field>
                          <Field label="Time" htmlFor={`u-time-${entry.id}`}>
                            <Input id={`u-time-${entry.id}`} name="time" type="time" defaultValue="09:00" required />
                          </Field>
                        </div>
                      </ActionForm>
                      <ActionForm
                        action={updateEditorialEntryAction}
                        submitLabel="Rename"
                        pendingLabel="Saving…"
                        variant="secondary"
                        size="sm"
                        compact
                      >
                        <input type="hidden" name="entryId" value={entry.id} />
                        <input type="hidden" name="channel" value={entry.channel} />
                        <Field label="Working title" htmlFor={`t-${entry.id}`}>
                          <Input id={`t-${entry.id}`} name="title" defaultValue={entry.title} required />
                        </Field>
                      </ActionForm>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <p className="mt-4 flex items-center gap-2 text-xs text-ink-soft">
        <Megaphone className="h-3.5 w-3.5" />
        Publishing a calendar entry records the decision. Distribution to a channel is a separate operation and is not
        performed here.
      </p>
    </>
  );
}
