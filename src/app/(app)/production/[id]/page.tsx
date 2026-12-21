import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getTaskDetail, listAssignableMemberships, listAssignableVolunteers } from "@/lib/domain/tasks";
import { formatDate, formatDateTime } from "@/lib/format";
import { addTaskNoteAction, updateTaskAction, updateTaskStatusAction } from "@/app/actions/production";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { KeyValue, Timeline } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Task" };

export default async function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const task = await getTaskDetail(ctx, id);
  if (!task) notFound();

  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "task.update");
  const canUpdateOwn = can(ctx.membership.role, "task.update_own");
  const canUpdate = canManage || (canUpdateOwn && task.assigneeMembershipId === ctx.membership.id);
  const [memberships, volunteers] = canManage
    ? await Promise.all([listAssignableMemberships(ctx), listAssignableVolunteers(ctx)])
    : [[], []];

  return (
    <>
      <PageHeader
        eyebrow="Production task"
        title={task.title}
        description={
          task.service
            ? `${task.service.title} · ${formatDate(task.service.startsAt, timeZone)} · ${task.service.venue}`
            : "Not linked to a service."
        }
        meta={
          <>
            <StatusPill value={task.status} />
            <StatusPill value={task.priority} />
            {task.dueAt ? (
              <span className="text-xs text-ink-muted">Due {formatDateTime(task.dueAt, timeZone)}</span>
            ) : null}
          </>
        }
        actions={
          task.service ? (
            <ButtonLink href={`/services/${task.service.id}`} variant="secondary" size="sm">
              <CalendarDays className="h-4 w-4" /> View service
            </ButtonLink>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Status and completion" description="Progress is recorded against your verified identity." />
            <CardBody>
              {canUpdate ? (
                <ActionForm action={updateTaskStatusAction} submitLabel="Update task" size="sm" successMessage="Task updated.">
                  <input type="hidden" name="taskId" value={task.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Status" htmlFor="status" required>
                      <Select id="status" name="status" defaultValue={task.status}>
                        <option value="TODO">To do</option>
                        <option value="IN_PROGRESS">In progress</option>
                        <option value="BLOCKED">Blocked</option>
                        <option value="COMPLETED">Completed</option>
                      </Select>
                    </Field>
                    <Field label="Completion / progress notes" htmlFor="completionNotes" className="md:col-span-2">
                      <Textarea
                        id="completionNotes"
                        name="completionNotes"
                        defaultValue={task.completionNotes ?? ""}
                        placeholder="What was done, or what is blocking progress?"
                      />
                    </Field>
                  </div>
                </ActionForm>
              ) : (
                <p className="text-sm text-ink-muted">
                  Only the assignee or a production manager can update this task.
                </p>
              )}
              {task.completionNotes ? (
                <div className="mt-4 rounded-lg border border-line bg-ivory-100 px-3 py-2 text-sm text-ink">
                  <p className="eyebrow mb-1">Completion notes</p>
                  {task.completionNotes}
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Task notes" description="Progress notes are kept with the task history." />
            <CardBody className="space-y-4">
              {canUpdate ? (
                <ActionForm action={addTaskNoteAction} submitLabel="Add note" size="sm" resetOnSuccess>
                  <input type="hidden" name="taskId" value={task.id} />
                  <Field label="Note" htmlFor="task-note">
                    <Textarea id="task-note" name="body" placeholder="Rehearsal completed; audio levels recorded." required />
                  </Field>
                </ActionForm>
              ) : null}
              {task.notesHistory.length === 0 ? (
                <EmptyState title="No notes yet" description="Progress notes appear here as the task moves." />
              ) : (
                <Timeline
                  items={task.notesHistory.map((note) => ({
                    id: note.id,
                    title: note.body,
                    meta: formatDateTime(note.createdAt, timeZone),
                    body: <span className="text-xs text-ink-soft">{note.author?.displayName ?? "Unknown"}</span>,
                  }))}
                />
              )}
            </CardBody>
          </Card>

          {canManage ? (
            <Card>
              <CardHeader title="Edit task" description="Reassign, reprioritise or reschedule." />
              <CardBody>
                <ActionForm action={updateTaskAction} submitLabel="Save task" size="sm" variant="secondary">
                  <input type="hidden" name="taskId" value={task.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Title" htmlFor="edit-title" required className="md:col-span-2">
                      <Input id="edit-title" name="title" defaultValue={task.title} required />
                    </Field>
                    <Field label="Priority" htmlFor="edit-priority" required>
                      <Select id="edit-priority" name="priority" defaultValue={task.priority}>
                        <option value="LOW">Low</option>
                        <option value="NORMAL">Normal</option>
                        <option value="HIGH">High</option>
                        <option value="URGENT">Urgent</option>
                      </Select>
                    </Field>
                    <Field label="Status" htmlFor="edit-status" required>
                      <Select id="edit-status" name="status" defaultValue={task.status}>
                        <option value="TODO">To do</option>
                        <option value="IN_PROGRESS">In progress</option>
                        <option value="BLOCKED">Blocked</option>
                        <option value="COMPLETED">Completed</option>
                      </Select>
                    </Field>
                    <Field label="Due date" htmlFor="edit-dueDate">
                      <Input
                        id="edit-dueDate"
                        name="dueDate"
                        type="date"
                        defaultValue={task.dueAt ? task.dueAt.toISOString().slice(0, 10) : ""}
                      />
                    </Field>
                    <Field label="Due time" htmlFor="edit-dueTime">
                      <Input
                        id="edit-dueTime"
                        name="dueTime"
                        type="time"
                        defaultValue={task.dueAt ? task.dueAt.toISOString().slice(11, 16) : ""}
                      />
                    </Field>
                    <Field label="Assign to team member" htmlFor="edit-membership">
                      <Select id="edit-membership" name="assigneeMembershipId" defaultValue={task.assigneeMembershipId ?? ""}>
                        <option value="">Unassigned</option>
                        {memberships.map((membership) => (
                          <option key={membership.id} value={membership.id}>
                            {membership.user.displayName}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Assign to volunteer" htmlFor="edit-volunteer">
                      <Select id="edit-volunteer" name="assigneeVolunteerId" defaultValue={task.assigneeVolunteerId ?? ""}>
                        <option value="">Unassigned</option>
                        {volunteers.map((volunteer) => (
                          <option key={volunteer.id} value={volunteer.id}>
                            {volunteer.fullName}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Description" htmlFor="edit-description" className="md:col-span-2">
                      <Textarea id="edit-description" name="description" defaultValue={task.description ?? ""} />
                    </Field>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <dl className="divide-y divide-line/70">
                <KeyValue label="Service">
                  {task.service ? (
                    <Link className="underline decoration-brass underline-offset-4" href={`/services/${task.service.id}`}>
                      {task.service.title}
                    </Link>
                  ) : (
                    "—"
                  )}
                </KeyValue>
                <KeyValue label="Department">{task.department?.name ?? "—"}</KeyValue>
                <KeyValue label="Assigned to">
                  {task.assigneeVolunteer?.fullName ??
                    task.assigneeMembership?.user.displayName ??
                    "Unassigned"}
                </KeyValue>
                <KeyValue label="Due">{task.dueAt ? formatDateTime(task.dueAt, timeZone) : "No due date"}</KeyValue>
                <KeyValue label="Created by">{task.createdBy?.displayName ?? "—"}</KeyValue>
                <KeyValue label="Description">{task.description ?? "No description recorded."}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ActivityFeed
                events={task.activity.map((event) => ({
                  id: event.id,
                  actorName: event.actorName,
                  action: event.action,
                  summary: event.summary,
                  createdAt: event.createdAt,
                }))}
              />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
