import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";
import { addMediaVersion, registerMedia, transitionMedia } from "@/lib/domain/media";
import {
  POST_PRODUCTION_STAGES,
  STAGE_PREREQUISITES,
  abandonRun,
  derivePipeline,
  getRunDetail,
  handOffToReview,
  listRuns,
  postProductionStateForAsset,
  recordStage,
  startRun,
} from "@/lib/domain/post-production";
import type { StageRecordForDerivation } from "@/lib/domain/post-production";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const file = (name: string, body: string) => new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

async function uploadedAsset(ctx: AuthContext = fixture.ctx.ADMIN, title = "Sunday highlights") {
  return registerMedia(ctx, { title, mediaType: "VIDEO" }, file("highlights.txt", "original-cut"));
}

async function openRun(ctx: AuthContext = fixture.ctx.ADMIN) {
  const asset = await uploadedAsset(ctx);
  const run = await startRun(ctx, { mediaAssetId: asset.id });
  return { asset, run };
}

const note = (stage: string) => `${stage} done — recorded by the test fixture.`;

/** Walks the whole pipeline, with the finish recorded by the ADMIN and QC by the OWNER. */
async function completedRun(assetId: string, runId: string) {
  for (const stage of ["INGEST", "EDIT", "GRAPHICS", "COLOR", "AUDIO_MIX", "FINISH"] as const) {
    await recordStage(fixture.ctx.ADMIN, { runId, stage, note: note(stage) });
  }
  await recordStage(fixture.ctx.OWNER, { runId, stage: "QUALITY_CHECK", note: note("QUALITY_CHECK") });
  return { assetId, runId };
}

describe("post-production pipeline derivation", () => {
  it("reports a stage nobody recorded as pending or blocked, never as complete", async () => {
    const { run } = await openRun();

    const detail = await getRunDetail(fixture.ctx.OWNER, run.id);
    expect(detail).not.toBeNull();
    expect(detail?.pipeline.readyForSignOff).toBe(false);
    expect(detail?.pipeline.nextStage).toBe("INGEST");

    const statuses = Object.fromEntries(detail!.pipeline.stages.map((stage) => [stage.stage, stage.status]));
    expect(statuses.INGEST).toBe("PENDING");
    expect(statuses.EDIT).toBe("BLOCKED");
    expect(statuses.QUALITY_CHECK).toBe("BLOCKED");
    // Nothing is complete: a run with no records cannot describe finished work.
    expect(detail!.pipeline.stages.filter((stage) => stage.status === "COMPLETE")).toHaveLength(0);
  });

  it("derives the dependency graph rather than a single line", async () => {
    const { run } = await openRun();

    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: note("ingest") });
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "EDIT", note: note("edit") });

    // Colour, graphics and the mix are siblings: any of them may be recorded next.
    const detail = await getRunDetail(fixture.ctx.OWNER, run.id);
    const statuses = Object.fromEntries(detail!.pipeline.stages.map((stage) => [stage.stage, stage.status]));
    expect(statuses.GRAPHICS).toBe("PENDING");
    expect(statuses.COLOR).toBe("PENDING");
    expect(statuses.AUDIO_MIX).toBe("PENDING");
    expect(statuses.FINISH).toBe("BLOCKED");

    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "COLOR", note: note("color") });

    const afterColour = await getRunDetail(fixture.ctx.OWNER, run.id);
    expect(afterColour!.pipeline.readyForSignOff).toBe(false);
    expect(afterColour!.pipeline.nextStage).toBe("GRAPHICS");
  });

  it("turns a recorded stage stale when its prerequisite is revised afterwards", async () => {
    const { run } = await openRun();
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: note("ingest") });
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "EDIT", note: note("edit") });
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "GRAPHICS", note: note("graphics") });

    const beforeRevision = await getRunDetail(fixture.ctx.OWNER, run.id);
    expect(beforeRevision!.pipeline.stages.find((stage) => stage.stage === "GRAPHICS")?.status).toBe("COMPLETE");

    // The picture is re-cut, so the graphics built against the old cut must be redone.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "EDIT", note: "Re-cut after the director's note." });

    const afterRevision = await getRunDetail(fixture.ctx.OWNER, run.id);
    const graphics = afterRevision!.pipeline.stages.find((stage) => stage.stage === "GRAPHICS");
    expect(graphics?.status).toBe("STALE");
    expect(graphics?.completions).toBe(1);
    expect(afterRevision!.pipeline.readyForSignOff).toBe(false);
    // The stale stage is the next thing to work on, not an invisible regression.
    expect(afterRevision!.pipeline.nextStage).toBe("GRAPHICS");
  });

  it("keeps every completion when a stage is revised instead of overwriting it", async () => {
    const { run } = await openRun();
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: "First ingest." });
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: "Re-ingested from the card." });

    const records = await prisma.postProductionStageRecord.findMany({ where: { runId: run.id }, orderBy: { completedAt: "asc" } });
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.note)).toEqual(["First ingest.", "Re-ingested from the card."]);
  });
});

describe("post-production guards", () => {
  it("refuses a stage whose prerequisite is missing, and names what is missing", async () => {
    const { run } = await openRun();

    await expect(
      recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "FINISH", note: note("finish") }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "FINISH", note: note("finish") }),
    ).rejects.toThrow(/graphics, colour and audio mix/);

    expect(await prisma.postProductionStageRecord.count({ where: { runId: run.id } })).toBe(0);
  });

  it("refuses a stage with no note, because the note is the evidence", async () => {
    const { run } = await openRun();

    await expect(recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: "   " })).rejects.toThrow();
    expect(await prisma.postProductionStageRecord.count({ where: { runId: run.id } })).toBe(0);
  });

  it("refuses a second open run for the same asset", async () => {
    const { asset } = await openRun();

    await expect(startRun(fixture.ctx.ADMIN, { mediaAssetId: asset.id })).rejects.toThrow(/already has an open/);
    expect(await prisma.postProductionRun.count({ where: { mediaAssetId: asset.id } })).toBe(1);
  });

  it("refuses post-production on an archived asset", async () => {
    const asset = await uploadedAsset();
    await transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "ARCHIVED" });

    await expect(startRun(fixture.ctx.ADMIN, { mediaAssetId: asset.id })).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a viewer", async () => {
    const asset = await uploadedAsset();
    await expect(startRun(fixture.ctx.VIEWER, { mediaAssetId: asset.id })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lets a volunteer work on their own asset and refuses someone else's", async () => {
    const own = await uploadedAsset(fixture.ctx.VOLUNTEER, "Volunteer's own cut");
    const run = await startRun(fixture.ctx.VOLUNTEER, { mediaAssetId: own.id });
    expect(run.state).toBe("OPEN");
    await expect(
      recordStage(fixture.ctx.VOLUNTEER, { runId: run.id, stage: "INGEST", note: note("ingest") }),
    ).resolves.toBeTruthy();

    const colleagues = await uploadedAsset(fixture.ctx.ADMIN, "Administrator's cut");
    await expect(startRun(fixture.ctx.VOLUNTEER, { mediaAssetId: colleagues.id })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("does not let a volunteer sign off quality control", async () => {
    const { run } = await openRun();

    for (const stage of ["INGEST", "EDIT", "GRAPHICS", "COLOR", "AUDIO_MIX", "FINISH"] as const) {
      await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage, note: note(stage) });
    }

    await expect(
      recordStage(fixture.ctx.VOLUNTEER, { runId: run.id, stage: "QUALITY_CHECK", note: note("qc") }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("does not let the person who finished the edit sign it off", async () => {
    const asset = await uploadedAsset();
    const run = await startRun(fixture.ctx.OWNER, { mediaAssetId: asset.id });

    for (const stage of ["INGEST", "EDIT", "GRAPHICS", "COLOR", "AUDIO_MIX", "FINISH"] as const) {
      await recordStage(fixture.ctx.OWNER, { runId: run.id, stage, note: note(stage) });
    }

    await expect(
      recordStage(fixture.ctx.OWNER, { runId: run.id, stage: "QUALITY_CHECK", note: note("qc") }),
    ).rejects.toThrow(/cannot also sign it off/);
    expect(await prisma.postProductionStageRecord.count({ where: { runId: run.id, stage: "QUALITY_CHECK" } })).toBe(0);
  });

  it("refuses to sign off quality control while an earlier stage is stale", async () => {
    const { run } = await openRun();
    for (const stage of ["INGEST", "EDIT", "GRAPHICS", "COLOR", "AUDIO_MIX", "FINISH"] as const) {
      await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage, note: note(stage) });
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "COLOR", note: "Re-graded at the client's request." });

    await expect(
      recordStage(fixture.ctx.OWNER, { runId: run.id, stage: "QUALITY_CHECK", note: note("qc") }),
    ).rejects.toThrow(/Every earlier stage must be current/);
  });

  it("keeps another institution's run out of reach", async () => {
    const { run } = await openRun();

    const otherInstitution = await prisma.institution.create({
      data: { slug: `test-other-${run.id.slice(0, 8)}`, name: "Other Chapel", location: "Elsewhere", country: "Nigeria" },
    });
    const outsider: AuthContext = {
      ...fixture.ctx.OWNER,
      institution: { ...fixture.ctx.OWNER.institution, id: otherInstitution.id },
    };

    expect(await getRunDetail(outsider, run.id)).toBeNull();
    await expect(
      recordStage(outsider, { runId: run.id, stage: "INGEST", note: note("ingest") }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await listRuns(outsider)).toHaveLength(0);
  });
});

describe("post-production review handoff", () => {
  it("hands a finished asset to review once, through the lifecycle map", async () => {
    const { asset, run } = await openRun();
    await completedRun(asset.id, run.id);

    const result = await handOffToReview(fixture.ctx.OWNER, { runId: run.id });
    expect(result.versionNumber).toBe(1);

    const after = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(after.lifecycle).toBe("REVIEW");
    expect(await activityCount(fixture.institutionId, "post_production.handed_off")).toBe(1);
  });

  it("refuses a handoff while the pipeline is not current", async () => {
    const { run } = await openRun();
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: note("ingest") });

    await expect(handOffToReview(fixture.ctx.OWNER, { runId: run.id })).rejects.toThrow(/not current/);
  });

  it("refuses a sign-off that belongs to an earlier version", async () => {
    const { asset, run } = await openRun();
    await completedRun(asset.id, run.id);
    expect(run.state).toBe("OPEN");

    // A new version arrives after quality control: the sign-off cannot cover it.
    await addMediaVersion(fixture.ctx.ADMIN, { mediaAssetId: asset.id, note: "Colour tweak" }, file("v2.txt", "second-cut"));

    await expect(handOffToReview(fixture.ctx.OWNER, { runId: run.id })).rejects.toThrow(
      /signed off version 1, but the asset is at version 2/,
    );
    const after = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(after.lifecycle).toBe("ORIGINAL");
  });

  it("re-signs the new version and then hands it over", async () => {
    const { asset, run } = await openRun();
    await completedRun(asset.id, run.id);
    await addMediaVersion(fixture.ctx.ADMIN, { mediaAssetId: asset.id, note: "Colour tweak" }, file("v2.txt", "second-cut"));

    const reSigned = await recordStage(fixture.ctx.OWNER, { runId: run.id, stage: "QUALITY_CHECK", note: "Checked v2." });
    expect(reSigned.versionNumber).toBe(2);

    const result = await handOffToReview(fixture.ctx.OWNER, { runId: run.id });
    expect(result.versionNumber).toBe(2);
    const after = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(after.lifecycle).toBe("REVIEW");
  });

  it("refuses a handoff for an asset that is already in review", async () => {
    const { asset, run } = await openRun();
    await completedRun(asset.id, run.id);
    await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });

    await expect(handOffToReview(fixture.ctx.OWNER, { runId: run.id })).rejects.toThrow(/already in review/);
  });

  it("closes the run when quality control is signed off", async () => {
    const { asset, run } = await openRun();
    await completedRun(asset.id, run.id);

    const detail = await getRunDetail(fixture.ctx.OWNER, run.id);
    expect(detail?.state).toBe("COMPLETE");
    expect(detail?.signedOffVersionNumber).toBe(1);
    expect(detail?.pipeline.readyForSignOff).toBe(true);
    expect(detail?.pipeline.nextStage).toBeNull();
  });
});

describe("post-production abandonment", () => {
  it("abandons a run with a reason and keeps its records", async () => {
    const { run } = await openRun();
    await recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "INGEST", note: note("ingest") });

    const abandoned = await abandonRun(fixture.ctx.ADMIN, {
      runId: run.id,
      reason: "Service was cancelled, so the edit is not needed.",
    });
    expect(abandoned.state).toBe("ABANDONED");
    expect(abandoned.abandonmentReason).toBe("Service was cancelled, so the edit is not needed.");
    expect(await prisma.postProductionStageRecord.count({ where: { runId: run.id } })).toBe(1);

    await expect(
      recordStage(fixture.ctx.ADMIN, { runId: run.id, stage: "EDIT", note: note("edit") }),
    ).rejects.toThrow(/abandoned/);
    await expect(handOffToReview(fixture.ctx.OWNER, { runId: run.id })).rejects.toThrow(/abandoned/);
  });

  it("refuses an abandonment with no usable reason", async () => {
    const { run } = await openRun();

    await expect(abandonRun(fixture.ctx.ADMIN, { runId: run.id, reason: "no" })).rejects.toBeInstanceOf(ConflictError);
    const after = await prisma.postProductionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.state).toBe("OPEN");
  });
});

describe("post-production reporting", () => {
  it("says nothing about an asset that has no run", async () => {
    const asset = await uploadedAsset();
    expect(await postProductionStateForAsset(fixture.ctx.OWNER, asset.id)).toBeNull();
  });

  it("reports the latest run's derived state, including a stale sign-off", async () => {
    const { asset, run } = await openRun();
    await completedRun(asset.id, run.id);
    await addMediaVersion(fixture.ctx.ADMIN, { mediaAssetId: asset.id }, file("v2.txt", "second-cut"));

    const state = await postProductionStateForAsset(fixture.ctx.OWNER, asset.id);
    expect(state).not.toBeNull();
    expect(state?.runId).toBe(run.id);
    expect(state?.state).toBe("COMPLETE");
    expect(state?.signedOffVersionNumber).toBe(1);
  });
});

describe("derivePipeline", () => {
  const at = (minutes: number): Date => new Date(Date.UTC(2026, 11, 31, 9, minutes, 0));
  const record = (stage: StageRecordForDerivation["stage"], minutes: number): StageRecordForDerivation => ({
    id: `${stage}-${minutes}`,
    stage,
    note: `${stage} at minute ${minutes}`,
    completedAt: at(minutes),
    versionNumber: 1,
    completedById: "user",
  });

  it("covers every stage in the pipeline exactly once", () => {
    const pipeline = derivePipeline([]);
    expect(pipeline.stages.map((stage) => stage.stage)).toEqual(POST_PRODUCTION_STAGES);
    expect(Object.keys(STAGE_PREREQUISITES).sort()).toEqual([...POST_PRODUCTION_STAGES].sort());
  });

  it("is ready only when every stage has a record newer than its prerequisites", () => {
    const complete = POST_PRODUCTION_STAGES.map((stage, index) => record(stage, index));
    expect(derivePipeline(complete).readyForSignOff).toBe(true);

    // Quality control recorded before the finish is stale, so the run is not ready.
    const outOfOrder = [
      ...POST_PRODUCTION_STAGES.filter((stage) => stage !== "QUALITY_CHECK").map((stage, index) => record(stage, index)),
      record("QUALITY_CHECK", 0),
    ];
    const pipeline = derivePipeline(outOfOrder);
    expect(pipeline.readyForSignOff).toBe(false);
    expect(pipeline.stages.find((stage) => stage.stage === "QUALITY_CHECK")?.status).toBe("STALE");
  });

  it("never reports a complete pipeline for an empty record set", () => {
    const pipeline = derivePipeline([]);
    expect(pipeline.readyForSignOff).toBe(false);
    expect(pipeline.stages.every((stage) => stage.status !== "COMPLETE")).toBe(true);
  });
});
