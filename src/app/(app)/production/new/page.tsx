import type { Metadata } from "next";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { listAssignableMemberships, listAssignableVolunteers } from "@/lib/domain/tasks";
import { listServiceOptions } from "@/lib/domain/services";
import { createTaskAction } from "@/app/actions/production";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { formatServiceLabel } from "@/lib/format";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage({
  searchParams,
}: {
  searchParams: Promise<{ serviceId?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "task.create")) return <AccessDenied />;

  const params = await searchParams;
  const [services, departments, memberships, volunteers] = await Promise.all([
    listServiceOptions(ctx),
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    listAssignableMemberships(ctx),
    listAssignableVolunteers(ctx),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Production management"
        title="New task"
        description="Assign a production responsibility to a team member or volunteer, with a priority and due date."
      />

      <Card className="max-w-3xl">
        <CardHeader title="Task details" />
        <CardBody>
          <ActionForm action={createTaskAction} submitLabel="Create task" pendingLabel="Creating…" variant="brass">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Task title" htmlFor="title" required className="md:col-span-2">
                <Input id="title" name="title" placeholder="Run full livestream rehearsal" required />
              </Field>
              <Field label="Service" htmlFor="serviceId" hint="Link the task to the gathering it supports.">
                <Select id="serviceId" name="serviceId" defaultValue={params.serviceId ?? ""}>
                  <option value="">No service</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {formatServiceLabel(service, ctx.institution.timezone)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Department" htmlFor="departmentId">
                <Select id="departmentId" name="departmentId" defaultValue={ctx.membership.departmentId ?? ""}>
                  <option value="">No department</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Priority" htmlFor="priority" required>
                <Select id="priority" name="priority" defaultValue="NORMAL">
                  <option value="LOW">Low</option>
                  <option value="NORMAL">Normal</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </Select>
              </Field>
              <Field label="Status" htmlFor="status" required>
                <Select id="status" name="status" defaultValue="TODO">
                  <option value="TODO">To do</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="BLOCKED">Blocked</option>
                  <option value="COMPLETED">Completed</option>
                </Select>
              </Field>
              <Field label="Due date" htmlFor="dueDate">
                <Input id="dueDate" name="dueDate" type="date" />
              </Field>
              <Field label="Due time" htmlFor="dueTime">
                <Input id="dueTime" name="dueTime" type="time" defaultValue="18:00" />
              </Field>
              <Field label="Assign to team member" htmlFor="assigneeMembershipId">
                <Select id="assigneeMembershipId" name="assigneeMembershipId" defaultValue="">
                  <option value="">Unassigned</option>
                  {memberships.map((membership) => (
                    <option key={membership.id} value={membership.id}>
                      {membership.user.displayName} · {membership.role.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Assign to volunteer" htmlFor="assigneeVolunteerId">
                <Select id="assigneeVolunteerId" name="assigneeVolunteerId" defaultValue="">
                  <option value="">Unassigned</option>
                  {volunteers.map((volunteer) => (
                    <option key={volunteer.id} value={volunteer.id}>
                      {volunteer.fullName}
                      {volunteer.department ? ` · ${volunteer.department.name}` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Description" htmlFor="description" className="md:col-span-2">
                <Textarea id="description" name="description" placeholder="What does done look like?" />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}
