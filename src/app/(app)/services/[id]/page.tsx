import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CalendarDays, Images, ListChecks, MapPin, Users, Video } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getServiceDetail } from "@/lib/domain/services";
import { buildReadiness } from "@/lib/domain/overview";
import { listAssignableVolunteers } from "@/lib/domain/tasks";
import { listEquipmentOptions } from "@/lib/domain/equipment";
import { formatDate, formatDateTime, formatTime, humanize } from "@/lib/format";
import { addServiceNoteAction } from "@/app/actions/services";
import {
  allocateEquipmentAction,
  assignVolunteerAction,
  releaseEquipmentFormAction,
  removeAssignmentFormAction,
} from "@/app/actions/volunteers";
import { reportIncidentAction } from "@/app/actions/equipment";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { KeyValue, SectionHeading, Timeline } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";
import { ReadinessChecklist } from "@/components/domain/readiness";

export const metadata: Metadata = { title: "Service" };

export default async function ServiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const service = await getServiceDetail(ctx, id);
  if (!service) notFound();

  const timeZone = ctx.institution.timezone;
  const canEdit = can(ctx.membership.role, "service.update");
  const canCreateTask = can(ctx.membership.role, "task.create");
  const canAssign = can(ctx.membership.role, "assignment.manage");
  const canAllocate = can(ctx.membership.role, "equipment.update");
  const canUploadMedia = can(ctx.membership.role, "media.create");
  const canReportIncident = can(ctx.membership.role, "incident.create");

  const [volunteers, equipmentOptions] = await Promise.all([
    canAssign ? listAssignableVolunteers(ctx) : Promise.resolve([]),
    canAllocate ? listEquipmentOptions(ctx) : Promise.resolve([]),
  ]);

  const completedTasks = service.tasks.filter((task) => task.status === "COMPLETED").length;
  const readiness = buildReadiness({
    id: service.id,
    status: service.status,
    startsAt: service.startsAt,
    tasks: service.tasks,
    assignments: service.assignments,
    equipment: service.equipment,
    media: service.media,
  });
  const allocatedIds = new Set(service.equipment.map((allocation) => allocation.equipmentId));

  return (
    <>
      <PageHeader
        eyebrow={`${service.department?.name ?? "No department"} · Service`}
        title={service.title}
        description={`${formatDate(service.startsAt, timeZone)} · ${formatTime(service.startsAt, timeZone)}`}
        meta={
          <>
            <StatusPill value={service.status} />
            {service.isDemo ? <Badge tone="brass">Demonstration data</Badge> : null}
            <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
              <MapPin className="h-3.5 w-3.5" /> {service.venue}
            </span>
            {service.endsAt ? (
              <span className="text-xs text-ink-muted">Ends {formatTime(service.endsAt, timeZone)}</span>
            ) : null}
          </>
        }
        actions={
          <>
            {canEdit ? (
              <ButtonLink href={`/services/${service.id}/edit`} variant="secondary" size="sm">
                Edit service
              </ButtonLink>
            ) : null}
            {canCreateTask ? (
              <ButtonLink href={`/production/new?serviceId=${service.id}`} variant="brass" size="sm">
                <ListChecks className="h-4 w-4" /> Add task
              </ButtonLink>
            ) : null}
            {can(ctx.membership.role, "archive.create") && service.status === "COMPLETED" ? (
              <ButtonLink
                href={`/archive/new?serviceId=${service.id}&title=${encodeURIComponent(service.title)}`}
                variant="secondary"
                size="sm"
              >
                File archive record
              </ButtonLink>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Production tasks"
              description={`${completedTasks} of ${service.tasks.length} tasks complete.`}
              action={
                canCreateTask ? (
                  <Link
                    href={`/production/new?serviceId=${service.id}`}
                    className="text-xs font-medium text-forest underline decoration-brass underline-offset-4"
                  >
                    Add task
                  </Link>
                ) : null
              }
            />
            {service.tasks.length === 0 ? (
              <EmptyState
                icon={<ListChecks className="h-5 w-5" />}
                title="No production tasks yet"
                description="Break the service down into the work the media team must complete before it starts."
                action={
                  canCreateTask ? (
                    <ButtonLink href={`/production/new?serviceId=${service.id}`} variant="brass" size="sm">
                      Add the first task
                    </ButtonLink>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {service.tasks.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/production/${task.id}`} className="text-sm font-medium text-ink hover:underline">
                        {task.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {task.assigneeVolunteer?.fullName ??
                          task.assigneeMembership?.user.displayName ??
                          "Unassigned"}{" "}
                        {task.department ? `· ${task.department.name}` : ""}
                        {task.dueAt ? ` · due ${formatDate(task.dueAt, timeZone)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill value={task.priority} />
                      <StatusPill value={task.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Volunteers"
              description={`${service.assignments.length} assigned to this service.`}
              action={<Users className="h-4 w-4 text-ink-soft" />}
            />
            {service.assignments.length === 0 ? (
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="No volunteers assigned"
                description="Assign the media team members who will serve at this gathering."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {service.assignments.map((assignment) => (
                  <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={assignment.volunteer.fullName} size="sm" />
                      <div className="min-w-0">
                        <Link
                          href={`/volunteers/${assignment.volunteer.id}`}
                          className="text-sm font-medium text-ink hover:underline"
                        >
                          {assignment.volunteer.fullName}
                        </Link>
                        <p className="text-xs text-ink-muted">
                          {assignment.position}
                          {assignment.callTime ? ` · call ${formatTime(assignment.callTime, timeZone)}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill value={assignment.status} />
                      {canAssign ? (
                        <form action={removeAssignmentFormAction}>
                          <input type="hidden" name="assignmentId" value={assignment.id} />
                          <input type="hidden" name="serviceId" value={service.id} />
                          <button type="submit" className="text-xs text-ink-soft hover:text-critical">
                            Remove
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canAssign ? (
              <details className="border-t border-line/70 px-5 py-3">
                <summary className="cursor-pointer text-sm font-medium text-forest">Assign a volunteer</summary>
                <ActionForm
                  action={assignVolunteerAction}
                  submitLabel="Assign volunteer"
                  size="sm"
                  compact
                  className="mt-4"
                  resetOnSuccess
                >
                  <input type="hidden" name="serviceId" value={service.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <Field label="Volunteer" htmlFor="assign-volunteer" required>
                      <Select id="assign-volunteer" name="volunteerId" required>
                        <option value="">Choose a volunteer</option>
                        {volunteers.map((volunteer) => (
                          <option key={volunteer.id} value={volunteer.id}>
                            {volunteer.fullName}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Position" htmlFor="assign-position" required>
                      <Input id="assign-position" name="position" placeholder="Camera 1" required />
                    </Field>
                    <Field label="Call time" htmlFor="assign-call">
                      <Input id="assign-call" name="callTime" type="datetime-local" />
                    </Field>
                  </div>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          <Card>
            <CardHeader
              title="Equipment allocated"
              description={`${service.equipment.length} items allocated to this service.`}
              action={<Video className="h-4 w-4 text-ink-soft" />}
            />
            {service.equipment.length === 0 ? (
              <EmptyState
                icon={<Video className="h-5 w-5" />}
                title="No equipment allocated"
                description="Allocate cameras, audio and streaming equipment to this service."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {service.equipment.map((allocation) => (
                  <li key={allocation.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/equipment/${allocation.equipment.id}`} className="text-sm font-medium text-ink hover:underline">
                        {allocation.equipment.name}
                      </Link>
                      <p className="text-xs text-ink-muted">
                        {allocation.equipment.assetTag} · {allocation.equipment.category}
                        {allocation.note ? ` · ${allocation.note}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {allocation.equipment.condition === "NEEDS_REPAIR" ||
                      allocation.equipment.condition === "RETIRED" ||
                      allocation.equipment.custodyStatus === "CHECKED_OUT" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-critical">
                          <AlertTriangle className="h-3 w-3" /> Not ready
                        </span>
                      ) : null}
                      <StatusPill value={allocation.equipment.condition} />
                      <StatusPill value={allocation.equipment.custodyStatus} />
                      {canAllocate ? (
                        <form action={releaseEquipmentFormAction}>
                          <input type="hidden" name="allocationId" value={allocation.id} />
                          <input type="hidden" name="serviceId" value={service.id} />
                          <button type="submit" className="text-xs text-ink-soft hover:text-critical">
                            Release
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canAllocate ? (
              <details className="border-t border-line/70 px-5 py-3">
                <summary className="cursor-pointer text-sm font-medium text-forest">Allocate equipment</summary>
                <ActionForm
                  action={allocateEquipmentAction}
                  submitLabel="Allocate equipment"
                  size="sm"
                  compact
                  className="mt-4"
                  resetOnSuccess
                >
                  <input type="hidden" name="serviceId" value={service.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Equipment" htmlFor="allocate-equipment" required>
                      <Select id="allocate-equipment" name="equipmentId" required>
                        <option value="">Choose equipment</option>
                        {equipmentOptions
                          .filter((item) => !allocatedIds.has(item.id))
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({item.assetTag})
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <Field label="Note" htmlFor="allocate-note">
                      <Input id="allocate-note" name="note" placeholder="Main camera for livestream" />
                    </Field>
                  </div>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          <Card>
            <CardHeader
              title="Media assets"
              description="Assets registered against this service."
              action={
                canUploadMedia ? (
                  <Link
                    href={`/media/new?serviceId=${service.id}`}
                    className="text-xs font-medium text-forest underline decoration-brass underline-offset-4"
                  >
                    Upload media
                  </Link>
                ) : null
              }
            />
            {service.media.length === 0 ? (
              <EmptyState
                icon={<Images className="h-5 w-5" />}
                title="No media registered"
                description="Upload the photographs or recordings produced at this service."
                action={
                  canUploadMedia ? (
                    <ButtonLink href={`/media/new?serviceId=${service.id}`} variant="brass" size="sm">
                      Upload media
                    </ButtonLink>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {service.media.map((asset) => (
                  <li key={asset.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/media/${asset.id}`} className="text-sm font-medium text-ink hover:underline">
                        {asset.title}
                      </Link>
                      <p className="text-xs text-ink-muted">
                        {humanize(asset.mediaType)} · {asset.uploadedBy.displayName}
                      </p>
                    </div>
                    <StatusPill value={asset.lifecycle} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Incidents" description="Anything that went wrong at this service." />
            {service.incidents.length === 0 ? (
              <EmptyState title="No incidents recorded" description="Incidents reported here feed the equipment history." />
            ) : (
              <ul className="divide-y divide-line/70">
                {service.incidents.map((incident) => (
                  <li key={incident.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-ink">{incident.title}</p>
                      <div className="flex gap-2">
                        <StatusPill value={incident.severity} />
                        <StatusPill value={incident.status} />
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {formatDateTime(incident.occurredAt, timeZone)} · {incident.reportedBy.displayName}
                      {incident.equipment ? ` · ${incident.equipment.name}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {canReportIncident ? (
              <details className="border-t border-line/70 px-5 py-3">
                <summary className="cursor-pointer text-sm font-medium text-forest">Report an incident</summary>
                <ActionForm action={reportIncidentAction} submitLabel="Record incident" size="sm" compact className="mt-4" resetOnSuccess>
                  <input type="hidden" name="serviceId" value={service.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Title" htmlFor="incident-title" required className="md:col-span-2">
                      <Input id="incident-title" name="title" placeholder="Camera 2 lost power during worship" required />
                    </Field>
                    <Field label="Severity" htmlFor="incident-severity" required>
                      <Select id="incident-severity" name="severity" defaultValue="MEDIUM">
                        <option value="LOW">Low</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="HIGH">High</option>
                        <option value="CRITICAL">Critical</option>
                      </Select>
                    </Field>
                    <Field label="Equipment (optional)" htmlFor="incident-equipment">
                      <Select id="incident-equipment" name="equipmentId" defaultValue="">
                        <option value="">Not equipment-related</option>
                        {equipmentOptions.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} ({item.assetTag})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="What happened?" htmlFor="incident-description" required className="md:col-span-2">
                      <Textarea id="incident-description" name="description" required />
                    </Field>
                  </div>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Service notes" description="Operational notes and decisions for this gathering." />
            <CardBody className="space-y-4">
              {canEdit ? (
                <ActionForm action={addServiceNoteAction} submitLabel="Add note" size="sm" resetOnSuccess>
                  <input type="hidden" name="serviceId" value={service.id} />
                  <Field label="Note" htmlFor="service-note">
                    <Textarea id="service-note" name="body" placeholder="Sound check moved to 08:15." required />
                  </Field>
                </ActionForm>
              ) : null}
              {service.serviceNotes.length === 0 ? (
                <EmptyState title="No notes yet" description="Notes are kept with the service for the next team." />
              ) : (
                <Timeline
                  items={service.serviceNotes.map((note) => ({
                    id: note.id,
                    title: note.body,
                    meta: formatDateTime(note.createdAt, timeZone),
                    body: <span className="text-xs text-ink-soft">{note.author?.displayName ?? "Unknown"}</span>,
                  }))}
                />
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Readiness" description="Recorded conditions for this service." />
            <CardBody>
              <ReadinessChecklist components={readiness.components} score={readiness.score} />
              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line/70 pt-3">
                <KeyValue label="Volunteers">{service.assignments.length}</KeyValue>
                <KeyValue label="Equipment">{service.equipment.length}</KeyValue>
                <KeyValue label="Media">{service.media.length}</KeyValue>
                <KeyValue label="Incidents">{service.incidents.length}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <dl className="divide-y divide-line/70">
                <KeyValue label="Date">{formatDate(service.startsAt, timeZone)}</KeyValue>
                <KeyValue label="Time">
                  {formatTime(service.startsAt, timeZone)}
                  {service.endsAt ? ` – ${formatTime(service.endsAt, timeZone)}` : ""}
                </KeyValue>
                <KeyValue label="Venue">{service.venue}</KeyValue>
                <KeyValue label="Department">{service.department?.name ?? "—"}</KeyValue>
                <KeyValue label="Created by">{service.createdBy?.displayName ?? "—"}</KeyValue>
                <KeyValue label="Description">{service.description ?? "No description recorded."}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Activity" description="Accountability for this service." />
            <CardBody>
              <ActivityFeed
                events={service.activity.map((event) => ({
                  id: event.id,
                  actorName: event.actorName,
                  action: event.action,
                  summary: event.summary,
                  createdAt: event.createdAt,
                }))}
              />
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <SectionHeading title="Need a reminder?" description="Service readiness is visible on the overview." />
              <ButtonLink href="/overview" variant="secondary" size="sm">
                <CalendarDays className="h-4 w-4" /> Back to overview
              </ButtonLink>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
