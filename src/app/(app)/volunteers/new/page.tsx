import type { Metadata } from "next";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { createVolunteerAction } from "@/app/actions/volunteers";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CheckboxField, Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Add volunteer" };

export default async function NewVolunteerPage() {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "volunteer.create")) return <AccessDenied />;

  const departments = await prisma.department.findMany({
    where: { institutionId: ctx.institution.id, isActive: true },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <PageHeader
        eyebrow="People"
        title="Add volunteer"
        description="Volunteer records track skills, availability and training progression. They do not grant application access."
      />

      <Card className="max-w-3xl">
        <CardHeader title="Volunteer profile" />
        <CardBody>
          <ActionForm action={createVolunteerAction} submitLabel="Add volunteer" pendingLabel="Saving…" variant="brass">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Full name" htmlFor="fullName" required className="md:col-span-2">
                <Input id="fullName" name="fullName" required />
              </Field>
              <Field label="Email" htmlFor="email">
                <Input id="email" name="email" type="email" />
              </Field>
              <Field label="Phone" htmlFor="phone">
                <Input id="phone" name="phone" />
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
              <Field label="Experience level" htmlFor="experienceLevel" required>
                <Select id="experienceLevel" name="experienceLevel" defaultValue="BEGINNER">
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="EXPERIENCED">Experienced</option>
                  <option value="LEAD">Lead</option>
                </Select>
              </Field>
              <Field label="Availability" htmlFor="availability" required>
                <Select id="availability" name="availability" defaultValue="WEEKLY">
                  <option value="WEEKLY">Weekly</option>
                  <option value="BIWEEKLY">Biweekly</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="ON_CALL">On call</option>
                  <option value="UNAVAILABLE">Unavailable</option>
                </Select>
              </Field>
              <Field label="Joined date" htmlFor="joinedDate">
                <Input id="joinedDate" name="joinedDate" type="date" />
              </Field>
              <div className="md:col-span-2">
                <CheckboxField name="isActive" label="Active volunteer" defaultChecked />
              </div>
              <Field label="Mentorship notes" htmlFor="mentorshipNotes" className="md:col-span-2">
                <Textarea id="mentorshipNotes" name="mentorshipNotes" placeholder="Who is mentoring them, and what are they working toward?" />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}
