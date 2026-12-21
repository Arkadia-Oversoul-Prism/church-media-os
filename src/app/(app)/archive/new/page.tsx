import type { Metadata } from "next";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listServiceOptions } from "@/lib/domain/services";
import { listMediaOptions } from "@/lib/domain/media";
import { storageStatus } from "@/lib/storage";
import { createArchiveAction } from "@/app/actions/archive";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Alert } from "@/components/ui/misc";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { formatServiceLabel, utcToZonedDateInput } from "@/lib/format";

export const metadata: Metadata = { title: "New archive record" };

export default async function NewArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ serviceId?: string; mediaAssetId?: string; title?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "archive.create")) return <AccessDenied />;

  const params = await searchParams;
  const [services, media] = await Promise.all([listServiceOptions(ctx), listMediaOptions(ctx)]);
  const storage = storageStatus();
  const today = utcToZonedDateInput(new Date(), ctx.institution.timezone);

  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="New archive record"
        description="A record is only claimed as archived after its file, if any, is successfully stored."
      />

      {storage.configured && !storage.durable ? <Alert tone="warning">{storage.message}</Alert> : null}

      <Card className="mt-4 max-w-3xl">
        <CardHeader title="Record details" />
        <CardBody>
          <ActionForm action={createArchiveAction} submitLabel="Create archive record" pendingLabel="Archiving…" variant="brass">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Title" htmlFor="title" required className="md:col-span-2">
                <Input id="title" name="title" defaultValue={params.title ?? ""} required />
              </Field>
              <Field label="Category" htmlFor="category" required>
                <Select id="category" name="category" defaultValue="SERVICE">
                  <option value="SERVICE">Service</option>
                  <option value="PROGRAMME">Programme</option>
                  <option value="SERMON_RECORDING">Sermon recording</option>
                  <option value="PUBLICATION">Publication</option>
                  <option value="MEDIA_ASSET">Media asset</option>
                  <option value="TECHNICAL_REPORT">Technical report</option>
                  <option value="POLICY_MANUAL">Policy / manual</option>
                  <option value="DECISION">Decision</option>
                  <option value="OTHER">Other</option>
                </Select>
              </Field>
              <Field label="Record date" htmlFor="recordDate" required>
                <Input id="recordDate" name="recordDate" type="date" defaultValue={today} required />
              </Field>
              <Field label="Reference code" htmlFor="referenceCode" hint="Unique within the institution when provided.">
                <Input id="referenceCode" name="referenceCode" placeholder="CMC-2026-014" />
              </Field>
              <Field label="Service" htmlFor="serviceId">
                <Select id="serviceId" name="serviceId" defaultValue={params.serviceId ?? ""}>
                  <option value="">Not linked to a service</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {formatServiceLabel(service, ctx.institution.timezone)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Media asset" htmlFor="mediaAssetId" className="md:col-span-2">
                <Select id="mediaAssetId" name="mediaAssetId" defaultValue={params.mediaAssetId ?? ""}>
                  <option value="">Not linked to a media asset</option>
                  {media.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.title} · {asset.lifecycle.toLowerCase()}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tags" htmlFor="tags" className="md:col-span-2" hint="Comma separated.">
                <Input id="tags" name="tags" placeholder="sermon, 2026, easter" />
              </Field>
              <Field label="File" htmlFor="file" className="md:col-span-2" hint="Optional. Maximum 25 MB. Uploading is only recorded when the write succeeds.">
                <Input id="file" name="file" type="file" className="py-2" />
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
