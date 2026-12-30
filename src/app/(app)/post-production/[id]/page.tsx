import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import {
  POST_PRODUCTION_STAGES,
  POST_PRODUCTION_STAGE_LABELS,
  STAGE_PREREQUISITES,
  getRunDetail,
} from "@/lib/domain/post-production";
import { abandonRunAction, handOffToReviewAction, recordStageAction } from "@/app/actions/post-production";
import { formatDateTime, humanize } from "@/lib/format";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Alert, KeyValue, Timeline } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Post-production run" };

export default async function PostProductionRunPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const run = await getRunDetail(ctx, id);
  if (!run) notFound();

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "media", entityId: run.mediaAssetId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, actorName: true, action: true, summary: true, createdAt: true },
  });

  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "post_production.manage");
  const canSignOff = can(ctx.membership.role, "post_production.signoff");
  const open = run.state === "OPEN";
  const currentVersionNumber = run.records.reduce((highest, record) => Math.max(highest, record.versionNumber ?? 0), 0);
  const signOffStale =
    run.signedOffVersionNumber !== null && currentVersionNumber > 0 && run.signedOffVersionNumber < currentVersionNumber;

  return (
    <>
      <PageHeader
        eyebrow="Post-production run"
        title={run.mediaAsset.title}
        description={`${humanize(run.mediaAsset.mediaType)} · started by ${run.createdBy.displayName} · ${formatDateTime(run.createdAt, timeZone)}`}
        meta={
          <>
            <StatusPill value={run.state} />
            <StatusPill value={run.mediaAsset.lifecycle} />
            {run.signedOffVersionNumber ? (
              <span className={signOffStale ? "text-xs text-caution" : "text-xs text-ink-muted"}>
                Signed off at version {run.signedOffVersionNumber}
                {signOffStale ? ` · asset is now at version ${currentVersionNumber}` : ""}
              </span>
            ) : null}
          </>
        }
        actions={
          <Link href="/post-production" className="btn btn-secondary btn-sm">
            All runs
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Pipeline"
              description="Every row is derived from the stage records. A stage with no record is pending or blocked, never complete."
              action={
                run.pipeline.nextStage ? (
                  <span className="text-xs text-ink-muted">Next: {(run.pipeline.nextStage ? POST_PRODUCTION_STAGE_LABELS[run.pipeline.nextStage] : "")}</span>
                ) : (
                  <span className="text-xs text-positive">Every stage current</span>
                )
              }
            />
            <CardBody className="space-y-2">
              {run.pipeline.stages.map((stage) => {
                const prerequisites = STAGE_PREREQUISITES[stage.stage];
                return (
                  <div key={stage.stage} className="rounded-lg border border-line bg-ivory-50/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-forest">{POST_PRODUCTION_STAGE_LABELS[stage.stage]}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {prerequisites.length > 0
                            ? `After ${prerequisites.map((entry) => POST_PRODUCTION_STAGE_LABELS[entry].toLowerCase()).join(", ")}`
                            : "Starting stage"}
                          {stage.completions > 1 ? ` · ${stage.completions} records` : ""}
                        </p>
                      </div>
                      <StatusPill value={stage.status} />
                    </div>
                    {stage.latest ? (
                      <p className="mt-1 text-xs text-ink-soft">
                        {stage.latest.note} · version {stage.latest.versionNumber ?? "unrecorded"} ·{" "}
                        {formatDateTime(stage.latest.completedAt, timeZone)}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </CardBody>
          </Card>

          {open && canManage ? (
            <Card>
              <CardHeader
                title="Record a stage"
                description="A note is required: it is the evidence of what this stage produced."
              />
              <CardBody>
                <ActionForm action={recordStageAction} submitLabel="Record stage" pendingLabel="Recording…" size="sm" resetOnSuccess>
                  <input type="hidden" name="runId" value={run.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Stage" htmlFor="stage" required>
                      <Select id="stage" name="stage" defaultValue={run.pipeline.nextStage ?? "INGEST"} required>
                        {POST_PRODUCTION_STAGES.map((stage) => (
                          <option key={stage} value={stage}>
                            {POST_PRODUCTION_STAGE_LABELS[stage]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <Field label="What did this stage produce?" htmlFor="note" required>
                    <Textarea id="note" name="note" placeholder="Cut locked at 4m12s; three graphics packages delivered." required />
                  </Field>
                  {!canSignOff ? (
                    <Alert tone="info">
                      Quality control needs the sign-off permission, and it cannot be given by the person who finished the
                      edit.
                    </Alert>
                  ) : null}
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Stage records" description="Append-only. A revised stage is a new row; the earlier row stays." />
            <CardBody>
              {run.records.length === 0 ? (
                <Alert tone="info">No stage has been recorded yet, so the pipeline has nothing to report.</Alert>
              ) : (
                <Timeline
                  items={run.records.map((record) => ({
                    id: record.id,
                    title: (
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-forest">{POST_PRODUCTION_STAGE_LABELS[record.stage]}</span>
                        <span className="text-xs text-ink-muted">version {record.versionNumber ?? "unrecorded"}</span>
                      </span>
                    ),
                    meta: `${record.completedBy.displayName} · ${formatDateTime(record.completedAt, timeZone)}`,
                    body: record.note,
                    tone: record.stage === "QUALITY_CHECK" ? "brass" : "default",
                  }))}
                />
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Hand off to review" description="Refused while the pipeline is not current, and refused when the sign-off belongs to an earlier version." />
            <CardBody className="space-y-3">
              {run.signedOffVersionNumber === null ? (
                <Alert tone="info">Quality control has not been signed off, so there is nothing to hand over.</Alert>
              ) : signOffStale ? (
                <Alert tone="warning">
                  The sign-off covers version {run.signedOffVersionNumber}, but the asset has moved on. Record quality
                  control again against the current version.
                </Alert>
              ) : run.mediaAsset.lifecycle === "REVIEW" ? (
                <Alert tone="info">This asset is already in review.</Alert>
              ) : run.mediaAsset.lifecycle !== "ORIGINAL" ? (
                <Alert tone="info">
                  An asset that is {humanize(run.mediaAsset.lifecycle).toLowerCase()} cannot be handed to review.
                </Alert>
              ) : null}

              {canSignOff && run.state !== "ABANDONED" ? (
                <ActionForm action={handOffToReviewAction} submitLabel="Hand to review" pendingLabel="Handing over…" size="sm">
                  <input type="hidden" name="runId" value={run.id} />
                </ActionForm>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Run" />
            <CardBody>
              <dl>
                <KeyValue label="Asset">{run.mediaAsset.title}</KeyValue>
                <KeyValue label="Original file">{run.mediaAsset.originalFilename}</KeyValue>
                <KeyValue label="Asset lifecycle">
                  <StatusPill value={run.mediaAsset.lifecycle} />
                </KeyValue>
                <KeyValue label="State">
                  <StatusPill value={run.state} />
                </KeyValue>
                <KeyValue label="Signed off">
                  {run.signedOffBy && run.signedOffAt
                    ? `${run.signedOffBy.displayName} · ${formatDateTime(run.signedOffAt, timeZone)}`
                    : "Not signed off"}
                </KeyValue>
                {run.abandonmentReason ? <KeyValue label="Abandoned because">{run.abandonmentReason}</KeyValue> : null}
              </dl>
            </CardBody>
          </Card>

          {open && canManage ? (
            <Card>
              <CardHeader title="Abandon this run" description="The records stay readable; the run simply stops." />
              <CardBody>
                <ActionForm action={abandonRunAction} submitLabel="Abandon run" pendingLabel="Abandoning…" variant="danger" size="sm">
                  <input type="hidden" name="runId" value={run.id} />
                  <Field label="Reason" htmlFor="reason" required>
                    <Textarea id="reason" name="reason" placeholder="Why this run is being abandoned." required />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ActivityFeed events={activity} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
