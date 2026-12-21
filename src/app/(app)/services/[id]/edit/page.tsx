import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { getServiceDetail } from "@/lib/domain/services";
import { updateServiceAction } from "@/app/actions/services";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { utcToZonedDateInput, utcToZonedInput } from "@/lib/format";

export const metadata: Metadata = { title: "Edit service" };

export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "service.update")) return <AccessDenied />;

  const { id } = await params;
  const [service, departments] = await Promise.all([
    getServiceDetail(ctx, id),
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id, isActive: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!service) notFound();

  const timeZone = ctx.institution.timezone;
  const durationMinutes = service.endsAt
    ? Math.max(15, Math.round((service.endsAt.getTime() - service.startsAt.getTime()) / 60_000))
    : 120;

  return (
    <>
      <PageHeader
        eyebrow="Service calendar"
        title="Edit service"
        description={`${service.title} · ${utcToZonedDateInput(service.startsAt, timeZone)}`}
      />

      <Card className="max-w-3xl">
        <CardHeader title="Service details" />
        <CardBody>
          <ActionForm action={updateServiceAction} submitLabel="Save changes" pendingLabel="Saving…" variant="brass">
            <input type="hidden" name="serviceId" value={service.id} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Service title" htmlFor="title" required className="md:col-span-2">
                <Input id="title" name="title" defaultValue={service.title} required />
              </Field>
              <Field label="Date" htmlFor="date" required>
                <Input id="date" name="date" type="date" defaultValue={utcToZonedDateInput(service.startsAt, timeZone)} required />
              </Field>
              <Field label="Start time" htmlFor="time" required>
                <Input
                  id="time"
                  name="time"
                  type="time"
                  defaultValue={utcToZonedInput(service.startsAt, timeZone).split("T")[1]}
                  required
                />
              </Field>
              <Field label="Duration (minutes)" htmlFor="durationMinutes" required>
                <Input
                  id="durationMinutes"
                  name="durationMinutes"
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  defaultValue={durationMinutes}
                  required
                />
              </Field>
              <Field label="Venue" htmlFor="venue" required>
                <Input id="venue" name="venue" defaultValue={service.venue} required />
              </Field>
              <Field label="Status" htmlFor="status" required>
                <Select id="status" name="status" defaultValue={service.status}>
                  <option value="PLANNED">Planned</option>
                  <option value="PREPARING">Preparing</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </Select>
              </Field>
              <Field label="Department" htmlFor="departmentId">
                <Select id="departmentId" name="departmentId" defaultValue={service.departmentId ?? ""}>
                  <option value="">No department</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Description" htmlFor="description" className="md:col-span-2">
                <Textarea id="description" name="description" defaultValue={service.description ?? ""} />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}
