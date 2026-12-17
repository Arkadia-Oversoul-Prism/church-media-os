import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { getArchiveDetail } from "@/lib/domain/archive";
import { formatBytes, formatDate, formatDateTime } from "@/lib/format";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { KeyValue } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Archive record" };

export default async function ArchiveDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const record = await getArchiveDetail(ctx, id);
  if (!record) notFound();

  const timeZone = ctx.institution.timezone;

  return (
    <>
      <PageHeader
        eyebrow={`Institutional Archive · ${record.category.replaceAll("_", " ").toLowerCase()}`}
        title={record.title}
        description={`${formatDate(record.recordDate, timeZone)}${record.referenceCode ? ` · ${record.referenceCode}` : ""}`}
        meta={
          <>
            {record.isDemo ? <Badge tone="gold">Demonstration record</Badge> : null}
            {record.storageKey ? (
              <a
                href={`/api/archive/${record.id}/file`}
                className="inline-flex items-center gap-1 text-xs font-medium text-midnight underline decoration-gold underline-offset-4"
              >
                <Download className="h-3.5 w-3.5" /> Download {record.filename ?? "file"}
              </a>
            ) : (
              <span className="text-xs text-ink-soft">No file attached</span>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Description" />
            <CardBody>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {record.description ?? "No description recorded."}
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Linked records" />
            <CardBody className="space-y-2 text-sm">
              <p>
                <span className="eyebrow mr-2">Service</span>
                {record.service ? (
                  <Link href={`/services/${record.service.id}`} className="underline decoration-gold underline-offset-4">
                    {record.service.title} · {formatDate(record.service.startsAt, timeZone)}
                  </Link>
                ) : (
                  "—"
                )}
              </p>
              <p>
                <span className="eyebrow mr-2">Media asset</span>
                {record.mediaAsset ? (
                  <Link href={`/media/${record.mediaAsset.id}`} className="underline decoration-gold underline-offset-4">
                    {record.mediaAsset.title} · {record.mediaAsset.lifecycle.toLowerCase()}
                  </Link>
                ) : (
                  "—"
                )}
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ActivityFeed
                events={record.activity.map((event) => ({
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

        <div className="space-y-6">
          <Card>
            <CardHeader title="Record metadata" />
            <CardBody>
              <dl className="divide-y divide-line/70">
                <KeyValue label="Category">{record.category.replaceAll("_", " ").toLowerCase()}</KeyValue>
                <KeyValue label="Record date">{formatDate(record.recordDate, timeZone)}</KeyValue>
                <KeyValue label="Reference code">{record.referenceCode ?? "—"}</KeyValue>
                <KeyValue label="Tags">{record.tags.length > 0 ? record.tags.join(", ") : "—"}</KeyValue>
                <KeyValue label="File">
                  {record.storageKey ? `${record.filename} · ${formatBytes(record.sizeBytes)}` : "No file attached"}
                </KeyValue>
                {record.checksum ? (
                  <KeyValue label="Checksum">
                    <span className="font-mono text-[11px]">{record.checksum.slice(0, 24)}…</span>
                  </KeyValue>
                ) : null}
                <KeyValue label="Archived by">{record.createdBy.displayName}</KeyValue>
                <KeyValue label="Created">{formatDateTime(record.createdAt, timeZone)}</KeyValue>
              </dl>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
