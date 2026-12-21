import type { Metadata } from "next";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { readPreferences } from "@/lib/domain/settings";
import { createServiceAction } from "@/app/actions/services";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { utcToZonedDateInput, zonedInputToUtc } from "@/lib/format";

export const metadata: Metadata = { title: "New service" };

function nextSundayInput(timeZone: string): string {
  const today = utcToZonedDateInput(new Date(), timeZone);
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(new Date());
  const order = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const index = order.indexOf(weekday);
  const offset = (7 - index) % 7;
  const base = zonedInputToUtc(`${today}T12:00`, timeZone);
  return utcToZonedDateInput(new Date(base.getTime() + offset * 86_400_000), timeZone);
}

export default async function NewServicePage() {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "service.create")) return <AccessDenied />;

  const [departments, institution] = await Promise.all([
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.institution.findUniqueOrThrow({ where: { id: ctx.institution.id } }),
  ]);
  const preferences = readPreferences(institution.settings);
  const defaultDate = nextSundayInput(ctx.institution.timezone);

  return (
    <>
      <PageHeader
        eyebrow="Service calendar"
        title="New service"
        description="Create the gathering first; production tasks, volunteers and equipment can then be attached to it."
      />

      <Card className="max-w-3xl">
        <CardHeader title="Service details" />
        <CardBody>
          <ActionForm action={createServiceAction} submitLabel="Create service" pendingLabel="Creating…" variant="brass">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Service title" htmlFor="title" required className="md:col-span-2">
                <Input id="title" name="title" placeholder="Sunday Celebration Service" required />
              </Field>
              <Field label="Date" htmlFor="date" required>
                <Input id="date" name="date" type="date" defaultValue={defaultDate} required />
              </Field>
              <Field label="Start time" htmlFor="time" required>
                <Input id="time" name="time" type="time" defaultValue="09:00" required />
              </Field>
              <Field label="Duration (minutes)" htmlFor="durationMinutes" required>
                <Input
                  id="durationMinutes"
                  name="durationMinutes"
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  defaultValue={preferences.defaultServiceDurationMinutes}
                  required
                />
              </Field>
              <Field label="Venue" htmlFor="venue" required>
                <Input id="venue" name="venue" defaultValue={preferences.defaultVenue} placeholder="Main Sanctuary" required />
              </Field>
              <Field label="Status" htmlFor="status" required>
                <Select id="status" name="status" defaultValue="PLANNED">
                  <option value="PLANNED">Planned</option>
                  <option value="PREPARING">Preparing</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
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
              <Field label="Description" htmlFor="description" className="md:col-span-2">
                <Textarea
                  id="description"
                  name="description"
                  placeholder="What is happening in this service, and what should the media team know?"
                />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}
