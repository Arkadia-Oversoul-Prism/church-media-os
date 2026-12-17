import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import {
  addMediaVersion,
  getMediaDetail,
  getMediaVersionFile,
  registerMedia,
  transitionMedia,
} from "@/lib/domain/media";
import { prisma } from "@/lib/db";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const file = (name: string, body: string) => new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

describe("media lifecycle and versions", () => {
  it("registers an upload as the immutable original version", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Service photo", mediaType: "PHOTO", tags: "worship, sunday" },
      file("service.txt", "original-bytes"),
    );

    expect(asset.lifecycle).toBe("ORIGINAL");
    expect(asset.institutionId).toBe(fixture.institutionId);

    const versions = await prisma.mediaVersion.findMany({ where: { mediaAssetId: asset.id } });
    expect(versions).toHaveLength(1);
    expect(versions[0].isOriginal).toBe(true);
    expect(versions[0].versionNumber).toBe(1);
    expect(await activityCount(fixture.institutionId, "media.registered")).toBe(1);
  });

  it("preserves the original when a new version is uploaded", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Service photo", mediaType: "PHOTO" },
      file("service.txt", "original-bytes"),
    );
    const originalBefore = await prisma.mediaVersion.findFirstOrThrow({
      where: { mediaAssetId: asset.id, isOriginal: true },
    });

    await addMediaVersion(fixture.ctx.ADMIN, { mediaAssetId: asset.id, note: "Colour graded" }, file("service-graded.txt", "edited-bytes"));

    const versions = await prisma.mediaVersion.findMany({
      where: { mediaAssetId: asset.id },
      orderBy: { versionNumber: "asc" },
    });
    expect(versions).toHaveLength(2);
    expect(versions[0].id).toBe(originalBefore.id);
    expect(versions[0].checksum).toBe(originalBefore.checksum);
    expect(versions[0].isOriginal).toBe(true);
    expect(versions[1].isOriginal).toBe(false);
    expect(versions[1].note).toBe("Colour graded");

    const reloaded = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(reloaded.originalFilename).toBe(originalBefore.filename);
  });

  it("rejects approval by a volunteer", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Service photo", mediaType: "PHOTO" },
      file("service.txt", "original-bytes"),
    );
    await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });

    await expect(
      transitionMedia(fixture.ctx.VOLUNTEER, { mediaAssetId: asset.id, to: "APPROVED" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("approves and publishes with a manager, recording approver and timestamps", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Service photo", mediaType: "PHOTO" },
      file("service.txt", "original-bytes"),
    );
    await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });
    const approved = await transitionMedia(fixture.ctx.OWNER, { mediaAssetId: asset.id, to: "APPROVED" });
    expect(approved.approvedAt).not.toBeNull();
    expect(approved.approvedById).toBe(fixture.ctx.OWNER.user.id);

    const published = await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "PUBLISHED" });
    expect(published.publishingStatus).toBe("PUBLISHED");
    expect(published.publishedAt).not.toBeNull();
  });

  it("rejects an invalid lifecycle jump", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Service photo", mediaType: "PHOTO" },
      file("service.txt", "original-bytes"),
    );
    await expect(
      transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "PUBLISHED" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("cannot read media versions across institutions", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Service photo", mediaType: "PHOTO" },
      file("service.txt", "original-bytes"),
    );
    const version = await prisma.mediaVersion.findFirstOrThrow({ where: { mediaAssetId: asset.id } });
    const other = await createFixture();

    await expect(getMediaVersionFile(other.ctx.OWNER, version.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await getMediaDetail(other.ctx.OWNER, asset.id)).toBeNull();
  });
});
