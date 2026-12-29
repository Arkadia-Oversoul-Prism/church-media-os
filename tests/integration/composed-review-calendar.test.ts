import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { registerMedia, transitionMedia } from "@/lib/domain/media";
import { createEditorialEntry, scheduleEditorialEntry } from "@/lib/domain/editorial";
import { prisma } from "@/lib/db";
import { addDays, dayKeyInZone } from "@/lib/domain/editorial-window";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const ROOT = path.resolve(__dirname, "../..");
const MIGRATIONS = path.join(ROOT, "prisma/migrations");
const SCHEMA = readFileSync(path.join(ROOT, "prisma/schema.prisma"), "utf8");

const file = (name: string, body: string) =>
  new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

const migrationDirs = readdirSync(MIGRATIONS).filter((entry) => !entry.includes("."));

function migrationSql(namePart: string): string {
  const dir = migrationDirs.find((entry) => entry.endsWith(namePart));
  if (!dir) throw new Error(`No migration directory ends with "${namePart}"`);
  return readFileSync(path.join(MIGRATIONS, dir, "migration.sql"), "utf8");
}

function dirFor(namePart: string): string {
  const dir = migrationDirs.find((entry) => entry.endsWith(namePart));
  if (!dir) throw new Error(`No migration directory ends with "${namePart}"`);
  return dir;
}

function createdTables(sql: string): string[] {
  return [...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map((match) => match[1]);
}

function declaredModels(): string[] {
  return [...SCHEMA.matchAll(/^model (\w+) \{/gm)].map((match) => match[1]);
}

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

function futureSlot(): { date: string; time: string } {
  const zone = fixture.ctx.OWNER.institution.timezone;
  return { date: addDays(dayKeyInZone(new Date(), zone), 2), time: "18:00" };
}

describe("review and editorial calendar composition", () => {
  it("publishes an asset only after a review decision records it, and links the entry to that asset", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Composition master", mediaType: "VIDEO", departmentId: fixture.departments.media },
      file("composition-master.txt", "version-one"),
    );
    await transitionMedia(fixture.ctx.ADMIN, { mediaAssetId: asset.id, to: "REVIEW" });
    await transitionMedia(fixture.ctx.OWNER, {
      mediaAssetId: asset.id,
      to: "APPROVED",
      rationale: "Colour and audio are correct.",
    });

    const entry = await createEditorialEntry(fixture.ctx.OWNER, {
      title: "Composition recap",
      channel: "SOCIAL",
      departmentId: fixture.departments.media,
      mediaAssetId: asset.id,
    });
    const scheduled = await scheduleEditorialEntry(fixture.ctx.OWNER, {
      entryId: entry.id,
      ...futureSlot(),
    });

    expect(scheduled.status).toBe("SCHEDULED");
    expect(scheduled.mediaAssetId).toBe(asset.id);

    const [reviews, reloaded] = await Promise.all([
      prisma.mediaReview.findMany({ where: { mediaAssetId: asset.id } }),
      prisma.editorialEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ]);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].decision).toBe("APPROVED");
    const reviewedVersion = await prisma.mediaVersion.findUniqueOrThrow({
      where: { id: reviews[0].mediaVersionId },
    });
    expect(reviewedVersion.mediaAssetId).toBe(asset.id);
    expect(reloaded.scheduledFor).toBeInstanceOf(Date);

    expect(await activityCount(fixture.institutionId, "media.approved")).toBe(1);
    expect(await activityCount(fixture.institutionId, "editorial.scheduled")).toBe(1);
  });

  it("writes a review and a calendar entry inside one transaction on one datasource", async () => {
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Atomic master", mediaType: "VIDEO", departmentId: fixture.departments.media },
      file("atomic-master.txt", "version-one"),
    );
    const version = await prisma.mediaVersion.findFirstOrThrow({ where: { mediaAssetId: asset.id } });

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.mediaReview.create({
          data: {
            institutionId: fixture.institutionId,
            mediaAssetId: asset.id,
            mediaVersionId: version.id,
            versionNumber: version.versionNumber,
            reviewerId: fixture.ctx.OWNER.user.id,
            decision: "APPROVED",
          },
        });
        await tx.editorialEntry.create({
          data: {
            institutionId: fixture.institutionId,
            mediaAssetId: asset.id,
            title: "Rolled back entry",
            channel: "SOCIAL",
            createdById: fixture.ctx.OWNER.user.id,
          },
        });
        throw new Error("roll back the composition probe");
      }),
    ).rejects.toThrow("roll back the composition probe");

    expect(await prisma.mediaReview.count({ where: { mediaAssetId: asset.id } })).toBe(0);
    expect(await prisma.editorialEntry.count({ where: { mediaAssetId: asset.id } })).toBe(0);
  });
});

describe("composed migration set", () => {
  it("carries one migration per domain and applies them in timestamp order", () => {
    expect(migrationDirs.filter((entry) => entry.endsWith("_media_reviews"))).toHaveLength(1);
    expect(migrationDirs.filter((entry) => entry.endsWith("_editorial_calendar"))).toHaveLength(1);
    expect(dirFor("_media_reviews") < dirFor("_editorial_calendar")).toBe(true);
  });

  it("creates disjoint tables, so neither migration depends on the other's DDL", () => {
    const reviews = createdTables(migrationSql("_media_reviews"));
    const editorial = createdTables(migrationSql("_editorial_calendar"));

    expect(reviews).toEqual(["MediaReview"]);
    expect(editorial).toEqual(["EditorialEntry"]);
    expect(reviews.filter((table) => editorial.includes(table))).toEqual([]);
  });

  it("leaves no table in the migrations that the schema does not declare", () => {
    const models = new Set(declaredModels());
    const tables = [
      ...createdTables(migrationSql("_media_reviews")),
      ...createdTables(migrationSql("_editorial_calendar")),
    ];

    expect(tables.filter((table) => !models.has(table))).toEqual([]);
    expect(models.has("MediaReview")).toBe(true);
    expect(models.has("EditorialEntry")).toBe(true);
  });
});
