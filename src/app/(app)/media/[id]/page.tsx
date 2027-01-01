import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, Download, FileText, Upload } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getMediaDetail } from "@/lib/domain/media";
import { listServiceOptions } from "@/lib/domain/services";
import {
  addMediaVersionAction,
  decideMediaReviewAction,
  transitionMediaFormAction,
  updateMediaMetaAction,
} from "@/app/actions/media";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { LifecycleTrack, MEDIA_STAGES } from "@/components/domain/lifecycle";
import { ActionForm } from "@/components/forms/action-form";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { formatBytes, formatDateTime, formatServiceLabel, humanize, utcToZonedDateInput } from "@/lib/format";
import { KeyValue } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Media asset" };

export default async function MediaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const asset = await getMediaDetail(ctx, id);
  if (!asset) notFound();

  const timeZone = ctx.institution.timezone;
  const services = can(ctx.membership.role, "media.create") ? await listServiceOptions(ctx) : [];
  const original = asset.versions.find((version) => version.isOriginal) ?? asset.versions[asset.versions.length - 1];
  const isUploader = asset.uploadedById === ctx.user.id;
  const canSubmitReview = can(ctx.membership.role, "media.review") || isUploader;
  const canApprove = can(ctx.membership.role, "media.approve");
  const canPublish = can(ctx.membership.role, "media.publish");
  const canArchiveAsset = can(ctx.membership.role, "media.archive");

  const actions: Array<{ to: string; label: string; allowed: boolean; tone: "primary" | "secondary" }> = [
    { to: "REVIEW", label: "Submit for review", allowed: canSubmitReview, tone: "secondary" },
    { to: "PUBLISHED", label: "Publish", allowed: canPublish, tone: "primary" },
    { to: "ARCHIVED", label: "Archive", allowed: canArchiveAsset, tone: "secondary" },
  ];

  // Approval and change requests are reviewer decisions; they are recorded through the
  // decision form so the reviewed version and the rationale are always captured.
  const allowedTargets: Record<string, string[]> = {
    ORIGINAL: ["REVIEW", "ARCHIVED"],
    REVIEW: ["APPROVED", "ORIGINAL", "ARCHIVED"],
    APPROVED: ["PUBLISHED", "ARCHIVED"],
    PUBLISHED: ["ARCHIVED"],
    ARCHIVED: [],
  };

  const isImage = original?.mimeType.startsWith("image/");
  const isVideo = original?.mimeType.startsWith("video/");
  const isAudio = original?.mimeType.startsWith("audio/");

  return (
    <>
      <PageHeader
        eyebrow={`Library · ${humanize(asset.mediaType)}`}
        title={asset.title}
        description={`${asset.originalFilename} · ${formatBytes(original?.sizeBytes ?? asset.sizeBytes)}`}
        meta={
          <>
            <StatusPill value={asset.lifecycle} />
            <StatusPill value={asset.publishingStatus} />
            {asset.isDemo ? <Badge tone="brass">Demonstration data</Badge> : null}
          </>
        }
        actions={
          <ButtonLink
            href={`/archive/new?mediaAssetId=${asset.id}${asset.serviceId ? `&serviceId=${asset.serviceId}` : ""}&title=${encodeURIComponent(asset.title)}`}
            variant="secondary"
            size="sm"
          >
            <Archive className="h-4 w-4" /> Archive record
          </ButtonLink>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Preview" description="The original file, served through an authorised route." />
            <CardBody>
              {original ? (
                <div className="overflow-hidden rounded-lg border border-line bg-ivory-100">
                  {isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/${original.id}`}
                      alt={asset.title}
                      className="max-h-[420px] w-full object-contain"
                    />
                  ) : isVideo ? (
                    <video controls className="max-h-[420px] w-full" src={`/api/files/${original.id}`} />
                  ) : isAudio ? (
                    <div className="p-6">
                      <audio controls className="w-full" src={`/api/files/${original.id}`} />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-ink-muted">
                      <FileText className="h-8 w-8 text-brass-600" />
                      <p className="text-sm">This file type has no inline preview.</p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-ink-muted">No file version is attached to this record.</p>
              )}
              {original ? (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                  <span>{original.filename}</span>
                  <span>{formatBytes(original.sizeBytes)}</span>
                  <span className="font-mono">sha256 {original.checksum.slice(0, 16)}…</span>
                  <a
                    href={`/api/files/${original.id}`}
                    className="inline-flex items-center gap-1 underline decoration-brass underline-offset-4"
                  >
                    <Download className="h-3.5 w-3.5" /> Download original
                  </a>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Lifecycle"
              description="Original → Review → Approved → Published → Archived. Each transition is recorded with the person and time."
            />
            <CardBody className="space-y-5">
              <LifecycleTrack stages={MEDIA_STAGES} current={asset.lifecycle} />
              {asset.lifecycle === "REVIEW" ? (
                <p className="rounded-md border border-caution/30 bg-caution/5 px-3 py-2 text-xs text-caution">
                  This asset is awaiting an approval decision. Review is not approval, and approval is not publication.
                </p>
              ) : null}
              {asset.lifecycle === "APPROVED" ? (
                <p className="rounded-md border border-caution/30 bg-caution/5 px-3 py-2 text-xs text-caution">
                  Approved {asset.approvedAt ? formatDateTime(asset.approvedAt, timeZone) : ""} but not published. Publishing
                  is a separate recorded decision.
                </p>
              ) : null}
              {asset.lifecycle === "PUBLISHED" ? (
                <p className="rounded-md border border-positive/30 bg-positive/5 px-3 py-2 text-xs text-positive">
                  Published {asset.publishedAt ? formatDateTime(asset.publishedAt, timeZone) : ""}. Archiving later will
                  withdraw it from publication while preserving every version.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {actions
                  .filter((action) => allowedTargets[asset.lifecycle]?.includes(action.to))
                  .map((action) =>
                    action.allowed ? (
                      <form key={action.to} action={transitionMediaFormAction}>
                        <input type="hidden" name="mediaAssetId" value={asset.id} />
                        <input type="hidden" name="to" value={action.to} />
                        <button
                          type="submit"
                          className={
                            action.tone === "primary"
                              ? "rounded-lg bg-forest px-3 py-2 text-xs font-medium text-ivory-50 hover:bg-forest-800"
                              : "rounded-lg border border-line bg-white px-3 py-2 text-xs font-medium text-forest hover:border-brass"
                          }
                        >
                          {action.label}
                        </button>
                      </form>
                    ) : (
                      <span
                        key={action.to}
                        className="rounded-lg border border-dashed border-line px-3 py-2 text-xs text-ink-soft"
                        title="Your role cannot perform this transition"
                      >
                        {action.label} (restricted)
                      </span>
                    ),
                  )}
                {allowedTargets[asset.lifecycle].length === 0 ? (
                  <p className="text-sm text-ink-muted">This asset is archived; no further transitions are available.</p>
                ) : null}
              </div>
              {asset.lifecycle === "REVIEW" ? (
                canApprove ? (
                  <ActionForm
                    action={decideMediaReviewAction}
                    submitLabel="Record decision"
                    size="sm"
                    resetOnSuccess
                    className="rounded-lg border border-line bg-ivory-50 p-4"
                  >
                    <input type="hidden" name="mediaAssetId" value={asset.id} />
                    <Field label="Decision" htmlFor="review-decision" required>
                      <Select id="review-decision" name="decision" defaultValue="APPROVED">
                        <option value="APPROVED">
                          Approve version {asset.versions[0]?.versionNumber ?? 1}
                        </option>
                        <option value="CHANGES_REQUESTED">Request changes</option>
                      </Select>
                    </Field>
                    <Field
                      label="Review note"
                      htmlFor="review-rationale"
                      hint="Required when you request changes: the author sees this note and must upload a new version."
                    >
                      <Textarea id="review-rationale" name="rationale" rows={3} placeholder="What must change?" />
                    </Field>
                  </ActionForm>
                ) : (
                  <p className="rounded-md border border-line bg-ivory-100 px-3 py-2 text-xs text-ink-muted">
                    Your role can submit for review but cannot record the decision. An approver must decide.
                  </p>
                )
              ) : null}
              <p className="text-xs text-ink-soft">
                Approval and change requests are recorded against the exact version reviewed. Publishing records the
                publication time. Archiving preserves every version and file.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Review history"
              description="Every decision is bound to the version that was reviewed. Decisions are append-only."
            />
            <CardBody>
              {asset.reviews.length === 0 ? (
                <p className="text-sm text-ink-muted">No review decision has been recorded for this asset.</p>
              ) : (
                <ol className="space-y-2">
                  {asset.reviews.map((review) => (
                    <li key={review.id} className="rounded-lg border border-line bg-ivory-50 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={review.decision === "APPROVED" ? "positive" : "caution"}>
                          {review.decision === "APPROVED" ? "Approved" : "Changes requested"}
                        </Badge>
                        <span className="text-xs font-medium text-ink">Version {review.versionNumber}</span>
                        <span className="text-xs text-ink-muted">· {review.reviewer.displayName}</span>
                        <span className="text-xs text-ink-soft">· {formatDateTime(review.createdAt, timeZone)}</span>
                        {review.reviewerId === asset.uploadedById ? <Badge tone="muted">Self-reviewed</Badge> : null}
                      </div>
                      {review.rationale ? (
                        <p className="mt-1 text-xs leading-relaxed text-ink">{review.rationale}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Versions" description="Originals are immutable. Edited files are added as new versions." />
            <ul className="divide-y divide-line/70">
              {asset.versions.map((version) => (
                <li key={version.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      Version {version.versionNumber}
                      {version.isOriginal ? (
                        <span className="ml-2 rounded-full border border-brass/40 bg-brass/10 px-2 py-0.5 text-[10px] uppercase tracking-label text-brass-700">
                          Original
                        </span>
                      ) : null}
                    </p>
                    <p className="break-words text-xs leading-relaxed text-ink-muted">
                      {version.filename} · {formatBytes(version.sizeBytes)} · {version.createdBy.displayName} ·{" "}
                      {formatDateTime(version.createdAt, timeZone)}
                    </p>
                    {version.note ? <p className="mt-0.5 text-xs text-ink-soft">{version.note}</p> : null}
                  </div>
                  <a
                    href={`/api/files/${version.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-forest underline decoration-brass underline-offset-4"
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </a>
                </li>
              ))}
            </ul>
            {can(ctx.membership.role, "media.create") ? (
              <details className="border-t border-line/70 px-5 py-3">
                <summary className="cursor-pointer text-sm font-medium text-forest">
                  <span className="inline-flex items-center gap-1.5">
                    <Upload className="h-4 w-4" /> Add a new version
                  </span>
                </summary>
                <ActionForm action={addMediaVersionAction} submitLabel="Upload version" size="sm" compact className="mt-4" resetOnSuccess>
                  <input type="hidden" name="mediaAssetId" value={asset.id} />
                  <Field label="File" htmlFor="version-file" required>
                    <Input id="version-file" name="file" type="file" required className="py-2" />
                  </Field>
                  <Field label="Version note" htmlFor="version-note">
                    <Input id="version-note" name="note" placeholder="Colour graded, audio normalised" />
                  </Field>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          {can(ctx.membership.role, "media.create") ? (
            <Card>
              <CardHeader title="Edit metadata" description="Metadata changes do not alter stored files." />
              <CardBody>
                <ActionForm action={updateMediaMetaAction} submitLabel="Save metadata" size="sm" variant="secondary">
                  <input type="hidden" name="mediaAssetId" value={asset.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Title" htmlFor="edit-title" required className="md:col-span-2">
                      <Input id="edit-title" name="title" defaultValue={asset.title} required />
                    </Field>
                    <Field label="Service" htmlFor="edit-service">
                      <Select id="edit-service" name="serviceId" defaultValue={asset.serviceId ?? ""}>
                        <option value="">No service</option>
                        {services.map((service) => (
                          <option key={service.id} value={service.id}>
                            {formatServiceLabel(service, timeZone)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Event date" htmlFor="edit-eventDate">
                      <Input
                        id="edit-eventDate"
                        name="eventDate"
                        type="date"
                        defaultValue={asset.eventDate ? utcToZonedDateInput(asset.eventDate, timeZone) : ""}
                      />
                    </Field>
                    <Field label="Tags" htmlFor="edit-tags" className="md:col-span-2">
                      <Input id="edit-tags" name="tags" defaultValue={asset.tags.join(", ")} />
                    </Field>
                    <Field label="Description" htmlFor="edit-description" className="md:col-span-2">
                      <Textarea id="edit-description" name="description" defaultValue={asset.description ?? ""} />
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
                <KeyValue label="Media type">{humanize(asset.mediaType)}</KeyValue>
                <KeyValue label="Service">
                  {asset.service ? (
                    <Link href={`/services/${asset.service.id}`} className="underline decoration-brass underline-offset-4">
                      {asset.service.title}
                    </Link>
                  ) : (
                    "—"
                  )}
                </KeyValue>
                <KeyValue label="Event date">
                  {asset.eventDate ? formatDateTime(asset.eventDate, timeZone) : "—"}
                </KeyValue>
                <KeyValue label="Uploaded by">{asset.uploadedBy.displayName}</KeyValue>
                <KeyValue label="Approved by">
                  {asset.approvedBy ? `${asset.approvedBy.displayName} · ${asset.approvedAt ? formatDateTime(asset.approvedAt, timeZone) : ""}` : "—"}
                </KeyValue>
                <KeyValue label="Published">
                  {asset.publishingStatus === "PUBLISHED" && asset.publishedAt
                    ? formatDateTime(asset.publishedAt, timeZone)
                    : "Not published"}
                </KeyValue>
                <KeyValue label="Tags">{asset.tags.length > 0 ? asset.tags.join(", ") : "—"}</KeyValue>
                <KeyValue label="Description">{asset.description ?? "—"}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Post-production"
              description="The craft pipeline for this asset, and the version any sign-off was given against."
            />
            <CardBody className="space-y-2">
              {asset.postProductionRuns.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  This asset has no post-production run.{" "}
                  <Link href="/post-production" className="underline decoration-brass underline-offset-4">
                    Start one
                  </Link>
                  .
                </p>
              ) : (
                <ul className="space-y-2">
                  {asset.postProductionRuns.map((run) => (
                    <li key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={`/post-production/${run.id}`}
                        className="text-sm text-ink underline decoration-brass underline-offset-4"
                      >
                        Run · {formatDateTime(run.createdAt, timeZone)}
                      </Link>
                      <span className="flex items-center gap-2">
                        {run.signedOffVersionNumber ? (
                          <span className="text-xs text-ink-soft">signed off at v{run.signedOffVersionNumber}</span>
                        ) : null}
                        <StatusPill value={run.state} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Archive links" description="Institutional records referencing this asset." />
            <CardBody>
              {asset.archives.length === 0 ? (
                <p className="text-sm text-ink-muted">No archive record references this asset yet.</p>
              ) : (
                <ul className="space-y-2">
                  {asset.archives.map((record) => (
                    <li key={record.id}>
                      <Link href={`/archive/${record.id}`} className="text-sm text-ink underline decoration-brass underline-offset-4">
                        {record.title}
                      </Link>
                      <span className="ml-2 font-mono text-[11px] text-ink-soft">{record.referenceCode}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ActivityFeed
                events={asset.activity.map((event) => ({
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
