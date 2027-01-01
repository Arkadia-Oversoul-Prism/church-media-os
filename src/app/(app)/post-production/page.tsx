import type { Metadata } from "next";
import Link from "next/link";
import { Clapperboard, Film } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { startRunAction } from "@/app/actions/post-production";
import { POST_PRODUCTION_STAGE_LABELS, listRuns } from "@/lib/domain/post-production";
import { listMediaOptions } from "@/lib/domain/media";
import { humanize } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Select } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Post-production" };

const STATES = ["ALL", "OPEN", "COMPLETE", "ABANDONED"] as const;

export default async function PostProductionPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "post_production.read")) return <AccessDenied />;

  const params = await searchParams;
  const state = (STATES as readonly string[]).includes(params.state ?? "") ? params.state : "ALL";
  const runs = await listRuns(ctx, { state: state as (typeof STATES)[number] });
  const canManage = can(ctx.membership.role, "post_production.manage");

  const open = runs.filter((run) => run.state === "OPEN").length;
  const awaitingSignOff = runs.filter((run) => run.state === "OPEN" && run.pipeline.readyForSignOff).length;
  const stale = runs.filter((run) => run.pipeline.stages.some((stage) => stage.status === "STALE")).length;

  const candidates = canManage
    ? (await listMediaOptions(ctx)).filter((asset) => asset.lifecycle !== "ARCHIVED")
    : [];

  return (
    <>
      <PageHeader
        eyebrow="Post-production"
        title="Post-production"
        description="One run per asset, one append-only record per craft stage. A stage nobody recorded reads as pending, and a sign-off is bound to the version it checked."
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Runs" value={String(runs.length)} hint="In this institution" />
        <StatTile label="Open" value={String(open)} hint="Still in the pipeline" />
        <StatTile
          label="Ready to sign off"
          value={String(awaitingSignOff)}
          hint="Every stage current"
          tone={awaitingSignOff > 0 ? "positive" : "default"}
        />
        <StatTile
          label="Out of date"
          value={String(stale)}
          hint="A prerequisite was revised"
          tone={stale > 0 ? "caution" : "default"}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <Card>
          <CardHeader
            title="Runs"
            description="Filtered by state. Stage progress is derived from the records, never stored."
            action={
              <div className="flex flex-wrap gap-1">
                {STATES.map((option) => (
                  <Link
                    key={option}
                    href={option === "ALL" ? "/post-production" : `/post-production?state=${option}`}
                    className="btn btn-secondary btn-sm"
                  >
                    {option === "ALL" ? "All" : humanize(option)}
                  </Link>
                ))}
              </div>
            }
          />
          <CardBody className="space-y-3">
            {runs.length === 0 ? (
              <EmptyState
                icon={<Film size={20} />}
                title="No post-production runs"
                description="A run tracks one asset through ingest, edit, graphics, colour, the audio mix, the finish and quality control."
              />
            ) : (
              runs.map((run) => {
                const current = run.pipeline.stages.filter((stage) => stage.status === "COMPLETE").length;
                return (
                  <Link
                    key={run.id}
                    href={`/post-production/${run.id}`}
                    className="block rounded-lg border border-line bg-ivory-50/60 p-3 transition hover:border-brass-400/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-forest">{run.mediaAsset.title}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {humanize(run.mediaAsset.mediaType)} · started by {run.createdBy.displayName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ink-muted">
                          {current}/{run.pipeline.stages.length} stages
                        </span>
                        <StatusPill value={run.state} />
                      </div>
                    </div>
                    {run.pipeline.nextStage ? (
                      <p className="mt-1 text-xs text-ink-soft">Next: {(run.pipeline.nextStage ? POST_PRODUCTION_STAGE_LABELS[run.pipeline.nextStage] : "")}</p>
                    ) : null}
                  </Link>
                );
              })
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Start a run" description="An asset can only have one open run at a time." />
          <CardBody>
            {canManage ? (
              candidates.length === 0 ? (
                <Alert tone="info">Every media asset here is archived or already has an open run.</Alert>
              ) : (
                <ActionForm action={startRunAction} submitLabel="Start post-production" pendingLabel="Starting…" size="sm">
                  <Field label="Media asset" htmlFor="mediaAssetId" required>
                    <Select id="mediaAssetId" name="mediaAssetId" defaultValue="" required>
                      <option value="">Choose an asset…</option>
                      {candidates.map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          {asset.title} · {humanize(asset.lifecycle)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </ActionForm>
              )
            ) : (
              <Alert tone="info">
                <span className="inline-flex items-center gap-1.5">
                  <Clapperboard size={14} /> Your role can read runs but not start one.
                </span>
              </Alert>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
