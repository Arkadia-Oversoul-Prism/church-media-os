import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { DELIVERABLE_TRANSITIONS, PROJECT_TRANSITIONS, getProjectDetail } from "@/lib/domain/projects";
import {
  addDeliverableAction,
  transitionDeliverableAction,
  transitionProjectAction,
  updateProjectAction,
  writeBriefAction,
} from "@/app/actions/projects";
import { formatDate, formatDateTime, humanize } from "@/lib/format";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Alert, KeyValue } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Project" };

const DELIVERABLE_KINDS = ["VIDEO", "PHOTO", "AUDIO", "GRAPHIC", "LIVESTREAM", "DOCUMENT", "OTHER"] as const;

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const project = await getProjectDetail(ctx, id);
  if (!project) notFound();

  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "project.manage");
  const currentBrief = project.briefs[0] ?? null;
  const nextStatuses = PROJECT_TRANSITIONS[project.status];
  const isClosed = project.status === "COMPLETE" || project.status === "CANCELLED";

  return (
    <>
      <PageHeader
        eyebrow={`Project ${project.code}`}
        title={project.title}
        description={
          project.summary ??
          `${project.department?.name ?? "Whole institution"} · created by ${project.createdBy.displayName}`
        }
        meta={
          <>
            <StatusPill value={project.status} />
            {project.dueAt ? <span className="text-xs text-ink-muted">Due {formatDate(project.dueAt, timeZone)}</span> : null}
            {project.owner ? (
              <span className="text-xs text-ink-muted">Owner {project.owner.user.displayName}</span>
            ) : null}
          </>
        }
        actions={
          <Link href="/projects" className="btn btn-secondary btn-sm">
            All projects
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Creative brief"
              description="Revisions are append-only, so what the team was working to at any point stays recorded."
              action={currentBrief ? <span className="text-xs text-ink-muted">Current revision v{currentBrief.version}</span> : null}
            />
            <CardBody className="space-y-4">
              {currentBrief ? (
                <dl>
                  <KeyValue label="Objective">{currentBrief.objective}</KeyValue>
                  <KeyValue label="Audience">{currentBrief.audience}</KeyValue>
                  <KeyValue label="Key message">{currentBrief.keyMessage}</KeyValue>
                  <KeyValue label="Constraints">{currentBrief.constraints ?? "None recorded"}</KeyValue>
                  <KeyValue label="References">{currentBrief.references ?? "None recorded"}</KeyValue>
                  <KeyValue label="Written">
                    {currentBrief.writtenBy.displayName} · {formatDateTime(currentBrief.createdAt, timeZone)}
                  </KeyValue>
                </dl>
              ) : (
                <Alert tone="warning">
                  No brief has been written, so this project cannot move to planned. A brief records the objective, the
                  audience and the message before production starts.
                </Alert>
              )}

              {canManage && !isClosed ? (
                <ActionForm
                  action={writeBriefAction}
                  submitLabel={currentBrief ? "Record new revision" : "Write brief"}
                  pendingLabel="Saving…"
                  size="sm"
                  resetOnSuccess
                >
                  <input type="hidden" name="projectId" value={project.id} />
                  <Field label="Objective" htmlFor="objective" required>
                    <Textarea id="objective" name="objective" placeholder="What this production must achieve." required />
                  </Field>
                  <Field label="Audience" htmlFor="audience" required>
                    <Input id="audience" name="audience" placeholder="Who it is for." required />
                  </Field>
                  <Field label="Key message" htmlFor="keyMessage" required>
                    <Input id="keyMessage" name="keyMessage" placeholder="The one thing they should take away." required />
                  </Field>
                  <Field label="Constraints" htmlFor="constraints">
                    <Textarea id="constraints" name="constraints" placeholder="Time, budget, access, tone." />
                  </Field>
                  <Field label="References" htmlFor="references">
                    <Textarea id="references" name="references" placeholder="Prior work, scripts, links." />
                  </Field>
                </ActionForm>
              ) : null}

              {project.briefs.length > 1 ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-ink-muted">Revision history</p>
                  <ul className="space-y-1 text-xs text-ink-soft">
                    {project.briefs.map((brief) => (
                      <li key={brief.id}>
                        v{brief.version} · {brief.writtenBy.displayName} · {formatDateTime(brief.createdAt, timeZone)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Deliverables"
              description="A deliverable is delivered with evidence and accepted by a second person."
            />
            <CardBody className="space-y-4">
              {project.deliverables.length === 0 ? (
                <EmptyState title="No deliverable listed" description="A project needs at least one deliverable before it can be planned." />
              ) : (
                <div className="space-y-3">
                  {project.deliverables.map((deliverable) => (
                    <div key={deliverable.id} className="rounded-lg border border-line/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">
                            {deliverable.title} <span className="text-xs text-ink-soft">×{deliverable.quantity}</span>
                          </p>
                          <p className="text-xs text-ink-soft">
                            {humanize(deliverable.kind)}
                            {deliverable.dueAt ? ` · due ${formatDate(deliverable.dueAt, timeZone)}` : ""}
                            {deliverable.mediaAsset ? ` · ${deliverable.mediaAsset.title}` : ""}
                          </p>
                        </div>
                        <StatusPill value={deliverable.state} />
                      </div>
                      {deliverable.deliveryNote ? (
                        <p className="mt-2 text-xs text-ink-muted">{deliverable.deliveryNote}</p>
                      ) : null}
                      {deliverable.deliveredBy ? (
                        <p className="mt-1 text-xs text-ink-soft">
                          Delivered by {deliverable.deliveredBy.displayName}
                          {deliverable.acceptedBy ? ` · accepted by ${deliverable.acceptedBy.displayName}` : ""}
                        </p>
                      ) : null}
                      {canManage && !isClosed && DELIVERABLE_TRANSITIONS[deliverable.state].length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {DELIVERABLE_TRANSITIONS[deliverable.state].map((next) => (
                            <ActionForm
                              key={next}
                              action={transitionDeliverableAction}
                              submitLabel={humanize(next)}
                              size="sm"
                              variant="secondary"
                              pendingLabel="Saving…"
                            >
                              <input type="hidden" name="deliverableId" value={deliverable.id} />
                              <input type="hidden" name="to" value={next} />
                              {next === "DELIVERED" ? (
                                <Field label="What was delivered" htmlFor={`note-${deliverable.id}`}>
                                  <Input id={`note-${deliverable.id}`} name="deliveryNote" placeholder="Asset name or note." />
                                </Field>
                              ) : null}
                            </ActionForm>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {canManage && !isClosed ? (
                <ActionForm action={addDeliverableAction} submitLabel="Add deliverable" size="sm" variant="secondary" compact>
                  <input type="hidden" name="projectId" value={project.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Title" htmlFor="deliverableTitle" required>
                      <Input id="deliverableTitle" name="title" placeholder="Sunday highlights reel" required />
                    </Field>
                    <Field label="Kind" htmlFor="deliverableKind" required>
                      <Select id="deliverableKind" name="kind" defaultValue="VIDEO">
                        {DELIVERABLE_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {humanize(kind)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Quantity" htmlFor="deliverableQuantity">
                      <Input id="deliverableQuantity" name="quantity" type="number" min={1} defaultValue={1} />
                    </Field>
                    <Field label="Due date" htmlFor="deliverableDueAt">
                      <Input id="deliverableDueAt" name="dueAt" type="date" />
                    </Field>
                  </div>
                </ActionForm>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Linked production tasks" description="Tasks record the work; the project records what the work must deliver." />
            <CardBody>
              {project.tasks.length === 0 ? (
                <EmptyState title="No task linked" description="Link tasks to this project from the production board." />
              ) : (
                <ul className="space-y-1 text-sm">
                  {project.tasks.map((task) => (
                    <li key={task.id} className="flex items-center justify-between gap-2 border-b border-line/40 py-1.5 last:border-0">
                      <Link href={`/production/${task.id}`} className="text-forest hover:underline">
                        {task.title}
                      </Link>
                      <StatusPill value={task.status} />
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Lifecycle" description="Only the moves below are permitted. A guarded move is refused with a reason." />
            <CardBody className="space-y-3">
              <dl>
                <KeyValue label="Status">{humanize(project.status)}</KeyValue>
                <KeyValue label="Starts">{project.startsAt ? formatDate(project.startsAt, timeZone) : "Not recorded"}</KeyValue>
                <KeyValue label="Due">{project.dueAt ? formatDate(project.dueAt, timeZone) : "Not recorded"}</KeyValue>
                <KeyValue label="Completed">
                  {project.completedAt ? formatDateTime(project.completedAt, timeZone) : "Not reached"}
                </KeyValue>
                <KeyValue label="Cancelled">
                  {project.cancellationReason
                    ? `${project.cancellationReason}${
                        project.cancelledAt ? ` (${formatDateTime(project.cancelledAt, timeZone)})` : ""
                      }`
                    : "Not cancelled"}
                </KeyValue>
              </dl>
              {canManage && !isClosed ? (
                <div className="flex flex-wrap gap-2">
                  {nextStatuses.map((next) => (
                    <ActionForm
                      key={next}
                      action={transitionProjectAction}
                      submitLabel={humanize(next)}
                      size="sm"
                      variant={next === "CANCELLED" ? "danger" : "primary"}
                      pendingLabel="Saving…"
                    >
                      <input type="hidden" name="projectId" value={project.id} />
                      <input type="hidden" name="to" value={next} />
                      {next === "CANCELLED" ? (
                        <Field label="Cancellation reason" htmlFor={`reason-${next}`} required>
                          <Input id={`reason-${next}`} name="reason" placeholder="Why this project is cancelled." required />
                        </Field>
                      ) : null}
                    </ActionForm>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink-soft">
                  {isClosed ? "A closed project cannot move again." : "Your role cannot change a project's status."}
                </p>
              )}
            </CardBody>
          </Card>

          {canManage && !isClosed ? (
            <Card>
              <CardHeader title="Project details" description="Department is fixed at creation; dates and owner can be corrected." />
              <CardBody>
                <ActionForm action={updateProjectAction} submitLabel="Save details" size="sm" compact>
                  <input type="hidden" name="projectId" value={project.id} />
                  <Field label="Title" htmlFor="projectTitle" required>
                    <Input id="projectTitle" name="title" defaultValue={project.title} required />
                  </Field>
                  <Field label="Summary" htmlFor="projectSummary">
                    <Textarea id="projectSummary" name="summary" defaultValue={project.summary ?? ""} />
                  </Field>
                  <Field label="Start date" htmlFor="projectStartsAt">
                    <Input id="projectStartsAt" name="startsAt" type="date" />
                  </Field>
                  <Field label="Due date" htmlFor="projectDueAt">
                    <Input id="projectDueAt" name="dueAt" type="date" />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Accountability" description="Every transition above writes an activity record." />
            <CardBody>
              <ActivityFeed events={project.activity} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
