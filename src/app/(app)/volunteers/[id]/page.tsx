import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GraduationCap, Sparkles } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { getVolunteerDetail } from "@/lib/domain/volunteers";
import {
  addSkillAction,
  addTrainingAction,
  removeAssignmentFormAction,
  removeSkillFormAction,
  updateAssignmentStatusFormAction,
  updateVolunteerAction,
} from "@/app/actions/volunteers";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CheckboxField, Field, Input, Select, Textarea } from "@/components/ui/field";
import { formatDate, formatDateTime, humanize } from "@/lib/format";
import { KeyValue } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Volunteer" };

export default async function VolunteerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const volunteer = await getVolunteerDetail(ctx, id);
  if (!volunteer) notFound();

  const timeZone = ctx.institution.timezone;
  const canUpdate = can(ctx.membership.role, "volunteer.update");
  const canAssign = can(ctx.membership.role, "assignment.manage");
  const isOwnProfile = volunteer.userId === ctx.user.id;
  const canSeeContact = canUpdate || isOwnProfile;
  const departments = canUpdate
    ? await prisma.department.findMany({
        where: { institutionId: ctx.institution.id, isActive: true },
        orderBy: { name: "asc" },
      })
    : [];

  return (
    <>
      <PageHeader
        eyebrow={`People · ${volunteer.department?.name ?? "No department"}`}
        title={volunteer.fullName}
        description={`${humanize(volunteer.experienceLevel)} · ${humanize(volunteer.availability)}`}
        meta={
          <>
            <StatusPill value={volunteer.isActive ? "ACTIVE" : "INACTIVE"} />
            {volunteer.isDemo ? <Badge tone="brass">Demonstration data</Badge> : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Profile" description="Contact information is visible only to people managers and the volunteer." />
            <CardBody>
              <div className="mb-4 flex items-center gap-4">
                <Avatar name={volunteer.fullName} size="lg" />
                <div>
                  <p className="font-display text-xl text-forest">{volunteer.fullName}</p>
                  <p className="text-sm text-ink-muted">
                    {volunteer.department?.name ?? "No department"} · joined{" "}
                    {volunteer.joinedAt ? formatDate(volunteer.joinedAt, timeZone) : "—"}
                  </p>
                </div>
              </div>
              <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                <KeyValue label="Email">{canSeeContact ? volunteer.email ?? "—" : "Restricted"}</KeyValue>
                <KeyValue label="Phone">{canSeeContact ? volunteer.phone ?? "—" : "Restricted"}</KeyValue>
                <KeyValue label="Experience">{humanize(volunteer.experienceLevel)}</KeyValue>
                <KeyValue label="Availability">{humanize(volunteer.availability)}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Skills" description="Recorded capabilities and self-assessed levels." action={<Sparkles className="h-4 w-4 text-ink-soft" />} />
            <CardBody className="space-y-4">
              {volunteer.skills.length === 0 ? (
                <p className="text-sm text-ink-muted">No skills recorded yet.</p>
              ) : (
                <ul className="space-y-2">
                  {volunteer.skills.map((skill) => (
                    <li key={skill.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-white px-3 py-2">
                      <div className="flex items-center gap-3">
                        <span className="text-sm text-ink">{skill.name}</span>
                        <span className="flex gap-0.5" aria-label={`Level ${skill.level} of 5`}>
                          {Array.from({ length: 5 }).map((_, index) => (
                            <span
                              key={index}
                              className={`h-1.5 w-3 rounded-full ${index < skill.level ? "bg-brass" : "bg-ivory-200"}`}
                            />
                          ))}
                        </span>
                      </div>
                      {canUpdate ? (
                        <form action={removeSkillFormAction}>
                          <input type="hidden" name="volunteerId" value={volunteer.id} />
                          <input type="hidden" name="skillId" value={skill.id} />
                          <button type="submit" className="text-xs text-ink-soft hover:text-critical">
                            Remove
                          </button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canUpdate ? (
                <ActionForm action={addSkillAction} submitLabel="Add skill" size="sm" compact resetOnSuccess>
                  <input type="hidden" name="volunteerId" value={volunteer.id} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Skill" htmlFor="skill-name" required>
                      <Input id="skill-name" name="name" placeholder="Livestream switching" required />
                    </Field>
                    <Field label="Level" htmlFor="skill-level">
                      <Select id="skill-level" name="level" defaultValue="3">
                        <option value="1">1 — Learning</option>
                        <option value="2">2</option>
                        <option value="3">3 — Competent</option>
                        <option value="4">4</option>
                        <option value="5">5 — Leads others</option>
                      </Select>
                    </Field>
                  </div>
                </ActionForm>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Training"
              description="Progress records are entered by leaders; they are not automatic certification."
              action={<GraduationCap className="h-4 w-4 text-ink-soft" />}
            />
            <CardBody className="space-y-4">
              {volunteer.training.length === 0 ? (
                <p className="text-sm text-ink-muted">No training records yet.</p>
              ) : (
                <ul className="divide-y divide-line/70 rounded-lg border border-line bg-white">
                  {volunteer.training.map((record) => (
                    <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-ink">{record.title}</p>
                        <p className="text-xs text-ink-muted">
                          {record.provider ?? "Internal"}
                          {record.completedAt ? ` · completed ${formatDate(record.completedAt, timeZone)}` : ""}
                        </p>
                      </div>
                      <StatusPill value={record.status} />
                    </li>
                  ))}
                </ul>
              )}
              {canUpdate ? (
                <ActionForm action={addTrainingAction} submitLabel="Add training record" size="sm" compact resetOnSuccess>
                  <input type="hidden" name="volunteerId" value={volunteer.id} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Title" htmlFor="training-title" required>
                      <Input id="training-title" name="title" placeholder="Camera operation basics" required />
                    </Field>
                    <Field label="Provider" htmlFor="training-provider">
                      <Input id="training-provider" name="provider" placeholder="Internal mentorship" />
                    </Field>
                    <Field label="Status" htmlFor="training-status" required>
                      <Select id="training-status" name="status" defaultValue="PLANNED">
                        <option value="PLANNED">Planned</option>
                        <option value="IN_PROGRESS">In progress</option>
                        <option value="COMPLETED">Completed</option>
                      </Select>
                    </Field>
                    <Field label="Completed date" htmlFor="training-date">
                      <Input id="training-date" name="completedDate" type="date" />
                    </Field>
                    <Field label="Notes" htmlFor="training-notes" className="sm:col-span-2">
                      <Textarea id="training-notes" name="notes" />
                    </Field>
                  </div>
                </ActionForm>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Service assignments" description="Where this volunteer has served, and when." />
            {volunteer.assignments.length === 0 ? (
              <CardBody>
                <p className="text-sm text-ink-muted">No assignments yet. Assign volunteers from a service page.</p>
              </CardBody>
            ) : (
              <ul className="divide-y divide-line/70">
                {volunteer.assignments.map((assignment) => (
                  <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <Link href={`/services/${assignment.service.id}`} className="text-sm font-medium text-ink hover:underline">
                        {assignment.service.title}
                      </Link>
                      <p className="text-xs text-ink-muted">
                        {formatDate(assignment.service.startsAt, timeZone)} · {assignment.position}
                        {assignment.callTime ? ` · call ${formatDateTime(assignment.callTime, timeZone)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill value={assignment.status} />
                      {canAssign ? (
                        <>
                          <form action={updateAssignmentStatusFormAction} className="flex items-center gap-1">
                            <input type="hidden" name="assignmentId" value={assignment.id} />
                            <input type="hidden" name="serviceId" value={assignment.service.id} />
                            <input type="hidden" name="volunteerId" value={volunteer.id} />
                            <select name="status" defaultValue={assignment.status} className="input h-8 w-28 text-xs">
                              <option value="ASSIGNED">Assigned</option>
                              <option value="CONFIRMED">Confirmed</option>
                              <option value="DECLINED">Declined</option>
                            </select>
                            <button type="submit" className="text-xs text-ink-soft hover:text-forest">
                              Set
                            </button>
                          </form>
                          <form action={removeAssignmentFormAction}>
                            <input type="hidden" name="assignmentId" value={assignment.id} />
                            <input type="hidden" name="serviceId" value={assignment.service.id} />
                            <button type="submit" className="text-xs text-ink-soft hover:text-critical">
                              Remove
                            </button>
                          </form>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {canUpdate ? (
            <Card>
              <CardHeader title="Edit profile" description="Changes are recorded in the activity log." />
              <CardBody>
                <ActionForm action={updateVolunteerAction} submitLabel="Save profile" size="sm" variant="secondary">
                  <input type="hidden" name="volunteerId" value={volunteer.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Full name" htmlFor="edit-fullName" required className="md:col-span-2">
                      <Input id="edit-fullName" name="fullName" defaultValue={volunteer.fullName} required />
                    </Field>
                    <Field label="Email" htmlFor="edit-email">
                      <Input id="edit-email" name="email" type="email" defaultValue={volunteer.email ?? ""} />
                    </Field>
                    <Field label="Phone" htmlFor="edit-phone">
                      <Input id="edit-phone" name="phone" defaultValue={volunteer.phone ?? ""} />
                    </Field>
                    <Field label="Department" htmlFor="edit-department">
                      <Select id="edit-department" name="departmentId" defaultValue={volunteer.departmentId ?? ""}>
                        <option value="">No department</option>
                        {departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Experience level" htmlFor="edit-level" required>
                      <Select id="edit-level" name="experienceLevel" defaultValue={volunteer.experienceLevel}>
                        <option value="BEGINNER">Beginner</option>
                        <option value="INTERMEDIATE">Intermediate</option>
                        <option value="EXPERIENCED">Experienced</option>
                        <option value="LEAD">Lead</option>
                      </Select>
                    </Field>
                    <Field label="Availability" htmlFor="edit-availability" required>
                      <Select id="edit-availability" name="availability" defaultValue={volunteer.availability}>
                        <option value="WEEKLY">Weekly</option>
                        <option value="BIWEEKLY">Biweekly</option>
                        <option value="MONTHLY">Monthly</option>
                        <option value="ON_CALL">On call</option>
                        <option value="UNAVAILABLE">Unavailable</option>
                      </Select>
                    </Field>
                    <Field label="Joined date" htmlFor="edit-joined">
                      <Input
                        id="edit-joined"
                        name="joinedDate"
                        type="date"
                        defaultValue={volunteer.joinedAt ? volunteer.joinedAt.toISOString().slice(0, 10) : ""}
                      />
                    </Field>
                    <div className="md:col-span-2">
                      <CheckboxField name="isActive" label="Active volunteer" defaultChecked={volunteer.isActive} />
                    </div>
                    <Field label="Mentorship notes" htmlFor="edit-mentorship" className="md:col-span-2">
                      <Textarea id="edit-mentorship" name="mentorshipNotes" defaultValue={volunteer.mentorshipNotes ?? ""} />
                    </Field>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Mentorship" />
            <CardBody>
              <p className="text-sm leading-relaxed text-ink-muted">
                {volunteer.mentorshipNotes ?? "No mentorship notes recorded."}
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Progression" description="A record, not an automatic certification." />
            <CardBody className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Skills recorded</span>
                <span className="font-medium text-ink">{volunteer.skills.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Training completed</span>
                <span className="font-medium text-ink">
                  {volunteer.training.filter((record) => record.status === "COMPLETED").length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Assignments</span>
                <span className="font-medium text-ink">{volunteer.assignments.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Confirmed</span>
                <span className="font-medium text-ink">
                  {volunteer.assignments.filter((assignment) => assignment.status === "CONFIRMED").length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Completed service</span>
                <span className="font-medium text-ink">
                  {volunteer.assignments.filter((assignment) => assignment.status === "COMPLETED").length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Declined</span>
                <span className={`font-medium ${volunteer.assignments.some((assignment) => assignment.status === "DECLINED") ? "text-critical" : "text-ink"}`}>
                  {volunteer.assignments.filter((assignment) => assignment.status === "DECLINED").length}
                </span>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Related activity" description="Actions on this volunteer and the services they serve." />
            <CardBody>
              <ActivityFeed
                events={volunteer.activity.map((event) => ({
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
