import { beforeEach, describe, expect, it } from "vitest";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { AuthContext } from "@/lib/auth/context";
import { registerMedia, transitionMedia } from "@/lib/domain/media";
import {
  createDestination,
  getDistributionSummary,
  listAwaitingDistribution,
  listDestinations,
  listDistributionRecords,
  recordDistribution,
  setDestinationStatus,
  withdrawDistribution,
} from "@/lib/domain/distribution";
import { createEditorialEntry } from "@/lib/domain/editorial";
import { prisma } from "@/lib/db";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const file = (name: string, body: string) => new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

async function approvedAsset(ctx: AuthContext, title = "Sunday sermon master") {
  const asset = await registerMedia(ctx, { title, mediaType: "VIDEO" }, file("master.txt", `master-${title}`));
  await transitionMedia(ctx, { mediaAssetId: asset.id, to: "REVIEW" });
  await transitionMedia(ctx, { mediaAssetId: asset.id, to: "APPROVED" });
  const version = await prisma.mediaVersion.findFirstOrThrow({
    where: { mediaAssetId: asset.id },
    orderBy: { versionNumber: "desc" },
  });
  return { asset, version };
}

async function destination(ctx: AuthContext, name = "Main channel") {
  return createDestination(ctx, { channel: "YOUTUBE", name });
}

describe("distribution destinations", () => {
  it("registers a destination and records the absent external reference as null", async () => {
    const created = await destination(fixture.ctx.OWNER);

    expect(created.channel).toBe("YOUTUBE");
    expect(created.status).toBe("ACTIVE");
    expect(created.externalRef).toBeNull();
    expect(await activityCount(fixture.institutionId, "distribution.destination_created")).toBe(1);
  });

  it("refuses a duplicate destination name within the same channel", async () => {
    await destination(fixture.ctx.OWNER, "Main channel");

    await expect(destination(fixture.ctx.OWNER, "main channel")).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.distributionDestination.count({ where: { institutionId: fixture.institutionId } })).toBe(1);
  });

  it("allows the same name on a different channel", async () => {
    await createDestination(fixture.ctx.OWNER, { channel: "YOUTUBE", name: "Main" });
    const other = await createDestination(fixture.ctx.OWNER, { channel: "SOCIAL", name: "Main" });

    expect(other.channel).toBe("SOCIAL");
    expect(await prisma.distributionDestination.count({ where: { institutionId: fixture.institutionId } })).toBe(2);
  });

  it("refuses a destination change from a department lead but lets them read", async () => {
    await expect(destination(fixture.ctx.DEPARTMENT_LEAD)).rejects.toBeInstanceOf(ForbiddenError);
    await destination(fixture.ctx.OWNER);

    expect(await listDestinations(fixture.ctx.DEPARTMENT_LEAD)).toHaveLength(1);
    expect(await listDestinations(fixture.ctx.VIEWER)).toHaveLength(1);
  });
});

describe("recording a delivery", () => {
  it("records an approved version against an active destination", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);

    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL",
      evidenceRef: "https://example.test/watch/abc",
    });

    expect(record.state).toBe("RECORDED");
    expect(record.deliveryMode).toBe("MANUAL");
    expect(record.deliveredAt).not.toBeNull();
    expect(record.evidenceRef).toBe("https://example.test/watch/abc");
    expect(record.recordedById).toBe(fixture.ctx.ADMIN.user.id);
    expect(await activityCount(fixture.institutionId, "distribution.recorded")).toBe(1);
  });

  it("keeps a missing evidence reference as null rather than inventing one", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);

    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL",
    });

    expect(record.evidenceRef).toBeNull();
  });

  it("refuses media that is not approved and writes no record", async () => {
    const asset = await registerMedia(fixture.ctx.ADMIN, { title: "Rough cut", mediaType: "VIDEO" }, file("rough.txt", "rough"));
    const version = await prisma.mediaVersion.findFirstOrThrow({ where: { mediaAssetId: asset.id } });
    const target = await destination(fixture.ctx.ADMIN);

    await expect(
      recordDistribution(fixture.ctx.ADMIN, {
        destinationId: target.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });

  it("refuses media still awaiting review", async () => {
    const asset = await registerMedia(fixture.ctx.ADMIN, { title: "In review", mediaType: "VIDEO" }, file("review.txt", "review"));
    await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });
    const version = await prisma.mediaVersion.findFirstOrThrow({ where: { mediaAssetId: asset.id } });
    const target = await destination(fixture.ctx.ADMIN);

    await expect(
      recordDistribution(fixture.ctx.ADMIN, {
        destinationId: target.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses automated dispatch with its own code and writes nothing", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);

    const failure = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "AUTOMATED",
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).code).toBe("DISPATCH_NOT_CONFIGURED");
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });

  it("refuses a version that belongs to a different asset", async () => {
    const first = await approvedAsset(fixture.ctx.ADMIN, "First master");
    const second = await approvedAsset(fixture.ctx.ADMIN, "Second master");
    const target = await destination(fixture.ctx.ADMIN);

    await expect(
      recordDistribution(fixture.ctx.ADMIN, {
        destinationId: target.id,
        mediaAssetId: first.asset.id,
        mediaVersionId: second.version.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses a disabled destination", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    await setDestinationStatus(fixture.ctx.ADMIN, { destinationId: target.id, status: "DISABLED" });

    await expect(
      recordDistribution(fixture.ctx.ADMIN, {
        destinationId: target.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await setDestinationStatus(fixture.ctx.ADMIN, { destinationId: target.id, status: "ACTIVE" });
    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL",
    });
    expect(record.state).toBe("RECORDED");
  });

  it("refuses to record the same version twice to one destination", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    const input = {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL" as const,
    };

    await recordDistribution(fixture.ctx.ADMIN, input);
    await expect(recordDistribution(fixture.ctx.ADMIN, input)).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.distributionRecord.count({ where: { institutionId: fixture.institutionId } })).toBe(1);
  });

  it("refuses a delivery recorded by a volunteer", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);

    await expect(
      recordDistribution(fixture.ctx.VOLUNTEER, {
        destinationId: target.id,
        mediaAssetId: asset.id,
        mediaVersionId: version.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("binds a delivery to the calendar entry that scheduled the same asset", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    const entry = await createEditorialEntry(fixture.ctx.ADMIN, {
      title: "Sunday highlights",
      channel: "YOUTUBE",
      mediaAssetId: asset.id,
    });

    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      editorialEntryId: entry.id,
      deliveryMode: "MANUAL",
    });

    expect(record.editorialEntryId).toBe(entry.id);
  });

  it("refuses a calendar entry that schedules a different asset", async () => {
    const first = await approvedAsset(fixture.ctx.ADMIN, "First master");
    const second = await approvedAsset(fixture.ctx.ADMIN, "Second master");
    const target = await destination(fixture.ctx.ADMIN);
    const entry = await createEditorialEntry(fixture.ctx.ADMIN, {
      title: "Second master slot",
      channel: "YOUTUBE",
      mediaAssetId: second.asset.id,
    });

    await expect(
      recordDistribution(fixture.ctx.ADMIN, {
        destinationId: target.id,
        mediaAssetId: first.asset.id,
        mediaVersionId: first.version.id,
        editorialEntryId: entry.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("withdrawing a delivery", () => {
  it("withdraws with a reason and keeps the history", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL",
      evidenceRef: "https://example.test/watch/abc",
    });

    const withdrawn = await withdrawDistribution(fixture.ctx.ADMIN, {
      recordId: record.id,
      reason: "Wrong cut was uploaded to the channel.",
    });

    expect(withdrawn.state).toBe("WITHDRAWN");
    expect(withdrawn.withdrawalReason).toBe("Wrong cut was uploaded to the channel.");
    expect(withdrawn.withdrawnAt).not.toBeNull();
    expect(withdrawn.evidenceRef).toBe("https://example.test/watch/abc");
    expect(await activityCount(fixture.institutionId, "distribution.withdrawn")).toBe(1);

    await expect(
      withdrawDistribution(fixture.ctx.ADMIN, { recordId: record.id, reason: "Withdrawing a second time." }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("requires a substantive withdrawal reason", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL",
    });

    await expect(
      withdrawDistribution(fixture.ctx.ADMIN, { recordId: record.id, reason: "wrong" }),
    ).rejects.toBeInstanceOf(AppError);
    const reloaded = await prisma.distributionRecord.findUniqueOrThrow({ where: { id: record.id } });
    expect(reloaded.state).toBe("RECORDED");
  });

  it("refuses to re-record a version that was withdrawn", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    const input = {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL" as const,
    };
    const record = await recordDistribution(fixture.ctx.ADMIN, input);
    await withdrawDistribution(fixture.ctx.ADMIN, { recordId: record.id, reason: "Wrong cut was uploaded." });

    await expect(recordDistribution(fixture.ctx.ADMIN, input)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("institution isolation and reporting", () => {
  it("cannot see or act on another institution's destination", async () => {
    const { asset, version } = await approvedAsset(fixture.ctx.ADMIN);
    const target = await destination(fixture.ctx.ADMIN);
    const record = await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: asset.id,
      mediaVersionId: version.id,
      deliveryMode: "MANUAL",
    });

    const other = await createFixture();
    const otherAsset = await approvedAsset(other.ctx.ADMIN, "Other institution master");
    const otherVersion = otherAsset.version;

    expect(await listDestinations(other.ctx.OWNER)).toHaveLength(0);
    expect(await listDistributionRecords(other.ctx.OWNER)).toHaveLength(0);

    await expect(
      recordDistribution(other.ctx.OWNER, {
        destinationId: target.id,
        mediaAssetId: otherAsset.asset.id,
        mediaVersionId: otherVersion.id,
        deliveryMode: "MANUAL",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      withdrawDistribution(other.ctx.OWNER, { recordId: record.id, reason: "Reaching into another institution." }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("reports counts over this institution only and flags approved media with no delivery", async () => {
    const delivered = await approvedAsset(fixture.ctx.ADMIN, "Delivered master");
    await approvedAsset(fixture.ctx.ADMIN, "Undelivered master");
    const target = await destination(fixture.ctx.ADMIN);
    await recordDistribution(fixture.ctx.ADMIN, {
      destinationId: target.id,
      mediaAssetId: delivered.asset.id,
      mediaVersionId: delivered.version.id,
      deliveryMode: "MANUAL",
    });

    const other = await createFixture();
    await destination(other.ctx.OWNER, "Their channel");

    const summary = await getDistributionSummary(fixture.ctx.OWNER);
    expect(summary.destinations).toEqual({ total: 1, active: 1, disabled: 0 });
    expect(summary.records).toEqual({ total: 1, recorded: 1, withdrawn: 0 });
    expect(summary.awaitingDistribution).toBe(1);
    expect(summary.dispatchAdapter).toBe("NOT_CONFIGURED");

    const awaiting = await listAwaitingDistribution(fixture.ctx.OWNER);
    expect(awaiting.map((asset) => asset.title)).toEqual(["Undelivered master"]);
  });
});
