import { beforeEach, describe, expect, it } from "vitest";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { addMediaVersion, getMediaDetail, registerMedia, transitionMedia } from "@/lib/domain/media";
import { prisma } from "@/lib/db";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const file = (name: string, body: string) => new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

async function assetInReview(overrides: { departmentId?: string } = {}) {
  const asset = await registerMedia(
    fixture.ctx.ADMIN,
    { title: "Easter service cut", mediaType: "VIDEO", departmentId: overrides.departmentId ?? "" },
    file("easter-cut.txt", "version-one"),
  );
  await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });
  return asset;
}

describe("media review decisions", () => {
  it("records an approval bound to the exact version that was reviewed", async () => {
    const asset = await assetInReview();

    const approved = await transitionMedia(fixture.ctx.OWNER, {
      mediaAssetId: asset.id,
      to: "APPROVED",
      rationale: "Colour and audio are correct.",
    });

    expect(approved.lifecycle).toBe("APPROVED");
    expect(approved.approvedById).toBe(fixture.ctx.OWNER.user.id);
    expect(approved.approvedAt).toBeInstanceOf(Date);

    const reviews = await prisma.mediaReview.findMany({ where: { mediaAssetId: asset.id } });
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({
      institutionId: fixture.institutionId,
      mediaAssetId: asset.id,
      versionNumber: 1,
      reviewerId: fixture.ctx.OWNER.user.id,
      decision: "APPROVED",
      rationale: "Colour and audio are correct.",
    });

    const reviewedVersion = await prisma.mediaVersion.findUniqueOrThrow({ where: { id: reviews[0].mediaVersionId } });
    expect(reviewedVersion.mediaAssetId).toBe(asset.id);
    expect(reviewedVersion.versionNumber).toBe(1);
    expect(await activityCount(fixture.institutionId, "media.approved")).toBe(1);
  });

  it("refuses a change request that carries no usable rationale", async () => {
    const asset = await assetInReview();

    const attempt = transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "ORIGINAL" });
    await expect(attempt).rejects.toBeInstanceOf(AppError);
    await attempt.catch((error: AppError) => {
      expect(error.status).toBe(422);
      expect(error.fieldErrors?.rationale?.[0]).toMatch(/at least 10 characters/);
    });

    const short = transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "ORIGINAL", rationale: "fix it" });
    await expect(short).rejects.toBeInstanceOf(AppError);

    const reloaded = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(reloaded.lifecycle).toBe("REVIEW");
    expect(await prisma.mediaReview.count({ where: { mediaAssetId: asset.id } })).toBe(0);
  });

  it("returns the asset to its author when changes are requested and keeps the history append-only", async () => {
    const asset = await assetInReview();

    const returned = await transitionMedia(fixture.ctx.OWNER, {
      mediaAssetId: asset.id,
      to: "ORIGINAL",
      rationale: "Lower the music bed by 3 dB and re-export.",
    });
    expect(returned.lifecycle).toBe("ORIGINAL");
    expect(returned.approvedById).toBeNull();
    expect(await activityCount(fixture.institutionId, "media.changes_requested")).toBe(1);

    const firstDecision = await prisma.mediaReview.findFirstOrThrow({ where: { mediaAssetId: asset.id } });
    expect(firstDecision.decision).toBe("CHANGES_REQUESTED");
    expect(firstDecision.rationale).toBe("Lower the music bed by 3 dB and re-export.");

    await addMediaVersion(fixture.ctx.ADMIN, { mediaAssetId: asset.id, note: "Music lowered" }, file("easter-cut-v2.txt", "version-two"));
    await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });
    await transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Approved after the fix." });

    const history = await prisma.mediaReview.findMany({
      where: { mediaAssetId: asset.id },
      orderBy: { createdAt: "asc" },
    });
    expect(history).toHaveLength(2);
    expect(history.map((review) => review.decision)).toEqual(["CHANGES_REQUESTED", "APPROVED"]);
    expect(history.map((review) => review.versionNumber)).toEqual([1, 2]);

    // The earlier decision is not rewritten by the later one.
    const rereadFirst = await prisma.mediaReview.findUniqueOrThrow({ where: { id: firstDecision.id } });
    expect(rereadFirst.decision).toBe(firstDecision.decision);
    expect(rereadFirst.rationale).toBe(firstDecision.rationale);
    expect(rereadFirst.mediaVersionId).toBe(firstDecision.mediaVersionId);
  });

  it("does not carry an approval over to a new version", async () => {
    const asset = await assetInReview();
    await transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Good to go." });

    await addMediaVersion(fixture.ctx.ADMIN, { mediaAssetId: asset.id, note: "Re-graded" }, file("easter-cut-v2.txt", "version-two"));

    const afterEdit = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(afterEdit.lifecycle).toBe("REVIEW");
    expect(afterEdit.approvedById).toBeNull();
    expect(afterEdit.approvedAt).toBeNull();

    await expect(
      transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "PUBLISHED" }),
    ).rejects.toBeInstanceOf(ConflictError);

    await transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Version two is correct." });
    const history = await prisma.mediaReview.findMany({ where: { mediaAssetId: asset.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((review) => review.versionNumber)).toEqual([1, 2]);
  });

  it("refuses a decision on an asset that is not awaiting review", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Unsubmitted asset", mediaType: "PHOTO" },
      file("unsubmitted.txt", "bytes"),
    );

    await expect(
      transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Looks fine." }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.mediaReview.count({ where: { mediaAssetId: asset.id } })).toBe(0);
  });

  // Proves the observable invariant (exactly one decision, one row) for concurrent reviewers.
  // Which mechanism rejects the loser is not discriminated here: the loser usually reads the
  // post-commit lifecycle and fails the transition check, so the `lifecycle: "REVIEW"` predicate
  // in the guarded update remains defence in depth rather than a test-proven path.
  it("records only one decision when two reviewers decide at the same time", async () => {
    const asset = await assetInReview();

    const results = await Promise.allSettled([
      transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Approved by the owner." }),
      transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Approved by the admin." }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect(await prisma.mediaReview.count({ where: { mediaAssetId: asset.id } })).toBe(1);
  });

  it("refuses a decision from roles without approval authority", async () => {
    const asset = await assetInReview();

    await expect(
      transitionMedia(fixture.ctx.VOLUNTEER, { mediaAssetId: asset.id, to: "APPROVED" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      transitionMedia(fixture.ctx.VIEWER, {
        mediaAssetId: asset.id,
        to: "ORIGINAL",
        rationale: "I would like this changed please.",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(await prisma.mediaReview.count({ where: { mediaAssetId: asset.id } })).toBe(0);
  });

  it("confines a department lead's decision to their own department", async () => {
    const soundAsset = await assetInReview({ departmentId: fixture.departments.sound });

    await expect(
      transitionMedia(fixture.ctx.DEPARTMENT_LEAD, {
        mediaAssetId: soundAsset.id,
        to: "APPROVED",
        rationale: "Approved outside my department.",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(await prisma.mediaReview.count({ where: { mediaAssetId: soundAsset.id } })).toBe(0);

    // An asset with no department belongs to managers only, so a lead cannot decide it either.
    const unscoped = await assetInReview();
    await expect(
      transitionMedia(fixture.ctx.DEPARTMENT_LEAD, {
        mediaAssetId: unscoped.id,
        to: "APPROVED",
        rationale: "Approving an unscoped asset.",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const mediaAsset = await assetInReview({ departmentId: fixture.departments.media });
    const approved = await transitionMedia(fixture.ctx.DEPARTMENT_LEAD, {
      mediaAssetId: mediaAsset.id,
      to: "APPROVED",
      rationale: "Approved inside my department.",
    });
    expect(approved.lifecycle).toBe("APPROVED");
  });

  it("conceals another institution's asset instead of deciding it", async () => {
    const asset = await assetInReview();
    const other = await createFixture();

    await expect(
      transitionMedia(other.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED", rationale: "Cross-tenant attempt." }),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(await prisma.mediaReview.count({ where: { mediaAssetId: asset.id } })).toBe(0);
    expect(await getMediaDetail(other.ctx.OWNER, asset.id)).toBeNull();
  });

  it("records a self-review transparently rather than blocking a single-operator institution", async () => {
    const asset = await assetInReview();

    await transitionMedia(fixture.ctx.ADMIN, {
      mediaAssetId: asset.id,
      to: "APPROVED",
      rationale: "Only approver available today.",
    });

    const review = await prisma.mediaReview.findFirstOrThrow({ where: { mediaAssetId: asset.id } });
    expect(review.reviewerId).toBe(asset.uploadedById);

    const event = await prisma.activityEvent.findFirstOrThrow({
      where: { institutionId: fixture.institutionId, action: "media.approved" },
    });
    expect(event.metadata).toMatchObject({ reviewerIsUploader: true, versionNumber: 1, decision: "APPROVED" });
  });

  it("surfaces the review history on the asset detail read", async () => {
    const asset = await assetInReview();
    await transitionMedia(fixture.ctx.OWNER, {
      mediaAssetId: asset.id,
      to: "ORIGINAL",
      rationale: "Please re-cut the opening titles.",
    });

    const detail = await getMediaDetail(fixture.ctx.ADMIN, asset.id);
    expect(detail).not.toBeNull();
    expect(detail?.reviews).toHaveLength(1);
    expect(detail?.reviews[0].decision).toBe("CHANGES_REQUESTED");
    expect(detail?.reviews[0].versionNumber).toBe(1);
    expect(detail?.reviews[0].reviewer.displayName).toBe(fixture.ctx.OWNER.user.displayName);
  });
});
