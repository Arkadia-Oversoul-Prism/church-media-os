import type { Metadata } from "next";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { listServiceOptions } from "@/lib/domain/services";
import { storageStatus } from "@/lib/storage";
import { registerMediaAction } from "@/app/actions/media";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Alert } from "@/components/ui/misc";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { formatServiceLabel } from "@/lib/format";

export const metadata: Metadata = { title: "Register media" };

export default async function NewMediaPage({
  searchParams,
}: {
  searchParams: Promise<{ serviceId?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "media.create")) return <AccessDenied />;

  const params = await searchParams;
  const [services, departments] = await Promise.all([
    listServiceOptions(ctx),
    prisma.department.findMany({
      where: { institutionId: ctx.institution.id, isActive: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const storage = storageStatus();

  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="Register media"
        description="The uploaded file becomes version 1 and is preserved as the original. Later edits add versions; they never overwrite it."
      />

      {!storage.configured ? (
        <Alert tone="warning" title="Storage is not configured">
          Configure a storage driver before uploading. Records cannot be created without a successful file write.
        </Alert>
      ) : !storage.durable ? (
        <Alert tone="warning" title="Local storage is not durable">
          {storage.message}
        </Alert>
      ) : null}

      <Card className="mt-4 max-w-3xl">
        <CardHeader title="Asset details" />
        <CardBody>
          <ActionForm action={registerMediaAction} submitLabel="Upload and register" pendingLabel="Uploading…" variant="brass">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="File" htmlFor="file" required className="md:col-span-2" hint="Maximum 25 MB. The original is never modified.">
                <Input id="file" name="file" type="file" required className="py-2" />
              </Field>
              <Field label="Title" htmlFor="title" required className="md:col-span-2">
                <Input id="title" name="title" placeholder="Sunday service — worship set" required />
              </Field>
              <Field label="Media type" htmlFor="mediaType" required>
                <Select id="mediaType" name="mediaType" defaultValue="PHOTO">
                  <option value="PHOTO">Photo</option>
                  <option value="VIDEO">Video</option>
                  <option value="AUDIO">Audio</option>
                  <option value="GRAPHIC">Graphic</option>
                  <option value="DOCUMENT">Document</option>
                  <option value="LIVESTREAM_RECORDING">Livestream recording</option>
                </Select>
              </Field>
              <Field label="Service" htmlFor="serviceId">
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
              <Field label="Event date" htmlFor="eventDate">
                <Input id="eventDate" name="eventDate" type="date" />
              </Field>
              <Field label="Tags" htmlFor="tags" className="md:col-span-2" hint="Comma separated, e.g. worship, sunday, choir.">
                <Input id="tags" name="tags" placeholder="worship, sunday" />
              </Field>
              <Field label="Description" htmlFor="description" className="md:col-span-2">
                <Textarea id="description" name="description" />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}
