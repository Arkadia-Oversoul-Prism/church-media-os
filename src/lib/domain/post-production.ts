import type { Prisma, PostProductionRunState, PostProductionStage } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission, isWithinDepartmentScope } from "@/lib/auth/policy";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import {
  parseInput,
  postProductionAbandonSchema,
  postProductionHandoffSchema,
  postProductionRecordSchema,
  postProductionStartSchema,
} from "@/lib/validation/schemas";
import { findMediaAsset, findPostProductionRun } from "./guards";
import { transitionMedia } from "./media";

/**
 * The craft pipeline, in the order an asset normally travels it. The list is the
 * canonical display order; the edges below are the actual dependencies, and they are
 * not a line — colour, graphics and the audio mix run in parallel once the picture
 * is cut.
 */
export const POST_PRODUCTION_STAGES: PostProductionStage[] = [
  "INGEST",
  "EDIT",
  "GRAPHICS",
  "COLOR",
  "AUDIO_MIX",
  "FINISH",
  "QUALITY_CHECK",
];

/** A stage may only be recorded once every stage it depends on has a record. */
export const STAGE_PREREQUISITES: Record<PostProductionStage, PostProductionStage[]> = {
  INGEST: [],
  EDIT: ["INGEST"],
  GRAPHICS: ["EDIT"],
  COLOR: ["EDIT"],
  AUDIO_MIX: ["EDIT"],
  FINISH: ["GRAPHICS", "COLOR", "AUDIO_MIX"],
  QUALITY_CHECK: ["FINISH"],
};

/** Display names, so the surfaces and the refusals do not disagree on spelling. */
export const POST_PRODUCTION_STAGE_LABELS: Record<PostProductionStage, string> = {
  INGEST: "Ingest",
  EDIT: "Edit",
  GRAPHICS: "Graphics",
  COLOR: "Colour",
  AUDIO_MIX: "Audio mix",
  FINISH: "Finish",
  QUALITY_CHECK: "Quality control",
};

export type StageStatus =
  /** No record, and at least one prerequisite is missing. */
  | "BLOCKED"
  /** No record, and every prerequisite is recorded and current. */
  | "PENDING"
  /** Recorded, and newer than every prerequisite's latest record. */
  | "COMPLETE"
  /** Recorded, but a prerequisite was revised afterwards, so it must be redone. */
  | "STALE";

export type StageRecordForDerivation = {
  id: string;
  stage: PostProductionStage;
  note: string;
  completedAt: Date;
  versionNumber: number | null;
  completedById: string;
};

export type StageState = {
  stage: PostProductionStage;
  status: StageStatus;
  latest: StageRecordForDerivation | null;
  completions: number;
};

export type PipelineState = {
  stages: StageState[];
  /** Every stage has a record that is newer than its prerequisites. */
  readyForSignOff: boolean;
  /** The stage that should be worked on next, or null when nothing is outstanding. */
  nextStage: PostProductionStage | null;
};

const STAGE_RECORD_SELECT = {
  id: true,
  stage: true,
  note: true,
  completedAt: true,
  versionNumber: true,
  completedById: true,
} satisfies Prisma.PostProductionStageRecordSelect;

/**
 * Derives the pipeline from the append-only records. Nothing about the pipeline is
 * stored as mutable state, so a surface cannot claim more than the records support:
 * a stage that was never recorded is `PENDING` or `BLOCKED`, never complete, and a
 * stage whose prerequisite was revised afterwards is `STALE` rather than satisfied.
 */
export function derivePipeline(records: StageRecordForDerivation[]): PipelineState {
  const byStage = new Map<PostProductionStage, StageRecordForDerivation[]>();
  for (const stage of POST_PRODUCTION_STAGES) byStage.set(stage, []);
  for (const record of records) byStage.get(record.stage)?.push(record);

  const latestOf = (stage: PostProductionStage): StageRecordForDerivation | null => {
    const candidates = byStage.get(stage) ?? [];
    if (candidates.length === 0) return null;
    return candidates.reduce((newest, candidate) => (candidate.completedAt > newest.completedAt ? candidate : newest));
  };

  const stages: StageState[] = POST_PRODUCTION_STAGES.map((stage) => {
    const candidates = byStage.get(stage) ?? [];
    const latest = latestOf(stage);
    const prerequisiteLatest = STAGE_PREREQUISITES[stage].map(latestOf);

    let status: StageStatus;
    if (!latest) {
      status = prerequisiteLatest.every((record) => record !== null) ? "PENDING" : "BLOCKED";
    } else if (prerequisiteLatest.some((record) => record !== null && record.completedAt > latest.completedAt)) {
      status = "STALE";
    } else {
      status = "COMPLETE";
    }

    return { stage, status, latest, completions: candidates.length };
  });

  return {
    stages,
    readyForSignOff: stages.every((state) => state.status === "COMPLETE"),
    nextStage: stages.find((state) => state.status === "PENDING" || state.status === "STALE")?.stage ?? null,
  };
}

/** "a", "a and b", "a, b and c" — a refusal should read like a sentence. */
function humanList(values: string[]): string {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} and ${values[values.length - 1]}`;
}

const stageLabel = (stage: PostProductionStage) => POST_PRODUCTION_STAGE_LABELS[stage].toLowerCase();

/**
 * Craft work is open to the run's owner and to anyone inside the asset's department
 * scope, mirroring the rule `addMediaVersion` applies to a new version. Governance
 * acts (starting a run on someone else's asset, handing it to review) stay scoped.
 */
function assertCanWorkOnAsset(
  ctx: AuthContext,
  asset: { departmentId: string | null; uploadedById: string },
  runOwnerId?: string,
): void {
  const withinScope = isWithinDepartmentScope(
    ctx.membership.role,
    ctx.membership.departmentId,
    asset.departmentId,
  );
  const owns = runOwnerId ? runOwnerId === ctx.user.id : asset.uploadedById === ctx.user.id;
  if (withinScope || owns) return;
  throw new ForbiddenError("You can only work on post-production for your own assets or within your own department.");
}

const MIN_ABANDONMENT_REASON = 10;
const MAX_ABANDONMENT_REASON = 2000;

const RUN_INCLUDE = {
  mediaAsset: {
    select: { id: true, title: true, lifecycle: true, mediaType: true, originalFilename: true, departmentId: true },
  },
  createdBy: { select: { displayName: true } },
  signedOffBy: { select: { displayName: true } },
  records: {
    include: { completedBy: { select: { displayName: true } } },
    orderBy: [{ completedAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.PostProductionRunInclude;

export type PostProductionRunDetail = Prisma.PostProductionRunGetPayload<{ include: typeof RUN_INCLUDE }>;

/** The version an asset is currently at. Every stage record is bound to one. */
async function currentVersionNumber(mediaAssetId: string): Promise<number | null> {
  const latest = await prisma.mediaVersion.aggregate({ where: { mediaAssetId }, _max: { versionNumber: true } });
  return latest._max.versionNumber ?? null;
}

export async function listRuns(ctx: AuthContext, filters: { state?: PostProductionRunState | "ALL" } = {}) {
  const where: Prisma.PostProductionRunWhereInput = { institutionId: ctx.institution.id };
  if (filters.state && filters.state !== "ALL") where.state = filters.state;

  const runs = await prisma.postProductionRun.findMany({
    where,
    include: {
      mediaAsset: { select: { id: true, title: true, lifecycle: true, mediaType: true } },
      createdBy: { select: { displayName: true } },
      signedOffBy: { select: { displayName: true } },
      records: { select: STAGE_RECORD_SELECT },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });

  return runs.map((run) => ({ ...run, pipeline: derivePipeline(run.records) }));
}

export async function getRunDetail(ctx: AuthContext, id: string) {
  const run = await prisma.postProductionRun.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: RUN_INCLUDE,
  });
  if (!run) return null;
  return { ...run, pipeline: derivePipeline(run.records) };
}

/** The open run for an asset, if there is one. Used by the media detail surface. */
export async function findOpenRunForAsset(ctx: AuthContext, mediaAssetId: string) {
  return prisma.postProductionRun.findFirst({
    where: { institutionId: ctx.institution.id, mediaAssetId, state: "OPEN" },
    select: { id: true, state: true, createdAt: true },
  });
}

export async function startRun(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "post_production.manage");
  const parsed = parseInput(postProductionStartSchema, input);
  const asset = await findMediaAsset(ctx, parsed.mediaAssetId);
  assertCanWorkOnAsset(ctx, asset);

  if (asset.lifecycle === "ARCHIVED") {
    throw new ConflictError("Archived media cannot enter post-production.");
  }

  const existing = await prisma.postProductionRun.findFirst({
    where: { institutionId: ctx.institution.id, mediaAssetId: asset.id, state: "OPEN" },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError("This asset already has an open post-production run. Finish or abandon it first.");
  }

  return prisma.$transaction(async (tx) => {
    const run = await tx.postProductionRun.create({
      data: {
        institutionId: ctx.institution.id,
        mediaAssetId: asset.id,
        createdById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "post_production.started",
      entityType: "media",
      entityId: asset.id,
      summary: `Post-production started for “${asset.title}”.`,
      metadata: { runId: run.id, lifecycle: asset.lifecycle },
    });
    return run;
  });
}

export async function recordStage(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "post_production.manage");
  const parsed = parseInput(postProductionRecordSchema, input);
  const run = await findPostProductionRun(ctx, parsed.runId);
  const asset = await findMediaAsset(ctx, run.mediaAssetId);
  assertCanWorkOnAsset(ctx, asset, run.createdById);

  if (run.state === "ABANDONED") {
    throw new ConflictError("This run was abandoned, so no further stage can be recorded against it.");
  }
  if (run.state === "COMPLETE" && parsed.stage !== "QUALITY_CHECK") {
    throw new ConflictError(
      "This run is complete. Only quality control can be recorded again, and only to cover a new version.",
    );
  }
  if (asset.lifecycle === "ARCHIVED") {
    throw new ConflictError("This asset is archived, so no post-production stage can be recorded.");
  }

  const records = await prisma.postProductionStageRecord.findMany({ where: { runId: run.id }, select: STAGE_RECORD_SELECT });
  const pipeline = derivePipeline(records);
  const stageState = pipeline.stages.find((entry) => entry.stage === parsed.stage);
  if (!stageState) throw new ConflictError("That stage is not part of the post-production pipeline.");

  if (stageState.status === "BLOCKED") {
    const missing = STAGE_PREREQUISITES[parsed.stage]
      .filter((prerequisite) => !records.some((record) => record.stage === prerequisite))
      .map(stageLabel);
    throw new ConflictError(`“${stageLabel(parsed.stage)}” needs ${humanList(missing)} recorded first.`);
  }

  if (parsed.stage === "QUALITY_CHECK") {
    assertPermission(ctx.membership.role, "post_production.signoff");
    const finish = records
      .filter((record) => record.stage === "FINISH")
      .sort((a, b) => +b.completedAt - +a.completedAt)[0];
    if (finish && finish.completedById === ctx.user.id) {
      throw new ConflictError("The person who finished the edit cannot also sign it off. Ask someone else to check it.");
    }
    if (pipeline.stages.some((entry) => entry.stage !== "QUALITY_CHECK" && entry.status !== "COMPLETE")) {
      throw new ConflictError("Every earlier stage must be current before quality control can be signed off.");
    }
  }

  const versionNumber = await currentVersionNumber(asset.id);
  if (versionNumber === null) throw new ConflictError("This asset has no stored version, so no stage can be bound to one.");

  const boundVersion = await prisma.mediaVersion.findFirst({
    where: { mediaAssetId: asset.id, versionNumber },
    select: { id: true },
  });

  return prisma.$transaction(async (tx) => {
    const record = await tx.postProductionStageRecord.create({
      data: {
        institutionId: ctx.institution.id,
        runId: run.id,
        stage: parsed.stage,
        note: parsed.note,
        mediaVersionId: boundVersion?.id ?? null,
        versionNumber,
        completedById: ctx.user.id,
      },
    });

    if (parsed.stage === "QUALITY_CHECK") {
      await tx.postProductionRun.update({
        where: { id: run.id },
        data: {
          state: "COMPLETE",
          completedAt: new Date(),
          signedOffById: ctx.user.id,
          signedOffAt: new Date(),
          signedOffVersionNumber: versionNumber,
        },
      });
    }

    await recordActivity(tx, ctx, {
      action: "post_production.stage_recorded",
      entityType: "media",
      entityId: asset.id,
      summary: `“${asset.title}” · ${stageLabel(parsed.stage)} recorded at version ${versionNumber}.`,
      metadata: { runId: run.id, stage: parsed.stage, versionNumber },
    });

    return record;
  });
}

export async function abandonRun(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "post_production.manage");
  const parsed = parseInput(postProductionAbandonSchema, input);
  const run = await findPostProductionRun(ctx, parsed.runId);
  const asset = await findMediaAsset(ctx, run.mediaAssetId);
  assertCanWorkOnAsset(ctx, asset, run.createdById);

  if (run.state !== "OPEN") {
    throw new ConflictError(`This run is already ${run.state.toLowerCase()}.`);
  }

  const reason = parsed.reason.trim();
  if (reason.length < MIN_ABANDONMENT_REASON) {
    throw new ConflictError(`Give an abandonment reason of at least ${MIN_ABANDONMENT_REASON} characters.`);
  }
  if (reason.length > MAX_ABANDONMENT_REASON) {
    throw new ConflictError(`Keep the abandonment reason under ${MAX_ABANDONMENT_REASON} characters.`);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.postProductionRun.update({
      where: { id: run.id },
      data: { state: "ABANDONED", abandonedAt: new Date(), abandonmentReason: reason },
    });
    await recordActivity(tx, ctx, {
      action: "post_production.abandoned",
      entityType: "media",
      entityId: asset.id,
      summary: `Post-production for “${asset.title}” abandoned: ${reason}`,
      metadata: { runId: run.id },
    });
    return updated;
  });
}

/**
 * The review handoff. A sign-off is bound to the version it checked, so it is
 * refused when the asset has moved on since — that is what stops a quality-control
 * decision from being inherited by an edit nobody looked at.
 *
 * The asset itself is moved through `transitionMedia`, so `REVIEW` keeps exactly one
 * entry path and the lifecycle map stays the single authority for it.
 */
export async function handOffToReview(ctx: AuthContext, input: unknown) {
  assertPermission(ctx.membership.role, "post_production.signoff");
  const parsed = parseInput(postProductionHandoffSchema, input);
  const run = await findPostProductionRun(ctx, parsed.runId);
  const asset = await findMediaAsset(ctx, run.mediaAssetId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, asset.departmentId, {
    resourceLabel: "media assets",
  });

  if (run.state === "ABANDONED") {
    throw new ConflictError("This run was abandoned, so there is nothing to hand over.");
  }

  const records = await prisma.postProductionStageRecord.findMany({ where: { runId: run.id }, select: STAGE_RECORD_SELECT });
  const pipeline = derivePipeline(records);
  if (!pipeline.readyForSignOff) {
    const outstanding = pipeline.stages
      .filter((entry) => entry.status !== "COMPLETE")
      .map((entry) => `${stageLabel(entry.stage)} (${entry.status.toLowerCase()})`);
    throw new ConflictError(`The pipeline is not current: ${outstanding.join(", ")}.`);
  }

  const versionNumber = await currentVersionNumber(asset.id);
  if (run.signedOffVersionNumber === null || run.signedOffVersionNumber !== versionNumber) {
    throw new ConflictError(
      `Quality control signed off version ${run.signedOffVersionNumber ?? "none"}, but the asset is at version ${versionNumber ?? "none"}. Record quality control again against the current version.`,
    );
  }

  if (asset.lifecycle === "REVIEW") {
    throw new ConflictError("This asset is already in review. A new version re-enters review on its own.");
  }
  if (asset.lifecycle !== "ORIGINAL") {
    throw new ConflictError(`A media asset in ${asset.lifecycle.toLowerCase()} cannot be handed to review.`);
  }

  await transitionMedia(ctx, { mediaAssetId: asset.id, to: "REVIEW" });

  await prisma.$transaction(async (tx) => {
    await recordActivity(tx, ctx, {
      action: "post_production.handed_off",
      entityType: "media",
      entityId: asset.id,
      summary: `“${asset.title}” handed to review at version ${versionNumber}.`,
      metadata: { runId: run.id, versionNumber, stages: records.length },
    });
  });

  return { mediaAssetId: asset.id, versionNumber };
}

/**
 * What a surface may say about an asset's craft state. Derived from records, never
 * stored: an asset with no run reports `null` rather than a completed pipeline.
 */
export async function postProductionStateForAsset(ctx: AuthContext, mediaAssetId: string) {
  const run = await prisma.postProductionRun.findFirst({
    where: { institutionId: ctx.institution.id, mediaAssetId },
    include: { records: { select: STAGE_RECORD_SELECT } },
    orderBy: { createdAt: "desc" },
  });
  if (!run) return null;
  return {
    runId: run.id,
    state: run.state,
    signedOffVersionNumber: run.signedOffVersionNumber,
    signedOffAt: run.signedOffAt,
    abandonmentReason: run.abandonmentReason,
    ...derivePipeline(run.records),
  };
}
