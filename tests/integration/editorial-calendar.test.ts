import { beforeEach, describe, expect, it } from "vitest";
import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";
import {
  cancelEditorialEntry,
  createEditorialEntry,
  getEditorialEntryDetail,
  listEditorialWindow,
  publishEditorialEntry,
  scheduleEditorialEntry,
  unscheduleEditorialEntry,
  updateEditorialEntry,
} from "@/lib/domain/editorial";
import { addDays, dayKeyInZone } from "@/lib/domain/editorial-window";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const LAGOS = "Africa/Lagos";

let fixture: Fixture;
let approvedAssetId: string;
let draftAssetId: string;

function today(): string {
  return dayKeyInZone(new Date(), LAGOS);
}

function dayFromNow(offset: number): string {
  return addDays(today(), offset);
}

async function makeAsset(ctx: AuthContext, lifecycle: "APPROVED" | "ORIGINAL", title: string) {
  return prisma.mediaAsset.create({
    data: {
      institutionId: ctx.institution.id,
      departmentId: ctx.membership.departmentId,
      title,
      originalFilename: `${title.toLowerCase().replaceAll(" ", "-")}.mp4`,
      mediaType: "VIDEO",
      uploadedById: ctx.user.id,
      lifecycle,
    },
  });
}

async function planEntry(ctx: AuthContext, overrides: Record<string, unknown> = {}) {
  return createEditorialEntry(ctx, {
    title: "Sunday recap",
    channel: "SOCIAL",
    ...(ctx.membership.departmentId ? { departmentId: ctx.membership.departmentId } : {}),
    ...overrides,
  });
}

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
  approvedAssetId = (await makeAsset(fixture.ctx.OWNER, "APPROVED", "Recap master")).id;
  draftAssetId = (await makeAsset(fixture.ctx.OWNER, "ORIGINAL", "Rough cut")).id;
});

describe("editorial calendar", () => {
  it("plans an entry inside the institution and records the decision", async () => {
    const entry = await planEntry(fixture.ctx.DEPARTMENT_LEAD, { title: "Easter announcement" });

    expect(entry.status).toBe("PLANNED");
    expect(entry.scheduledFor).toBeNull();
    expect(entry.institutionId).toBe(fixture.institutionId);
    expect(entry.departmentId).toBe(fixture.departments.media);

    const persisted = await prisma.editorialEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(persisted.createdById).toBe(fixture.ctx.DEPARTMENT_LEAD.user.id);
    expect(await activityCount(fixture.institutionId, "editorial.planned")).toBe(1);
  });

  it("refuses planning to a volunteer and writes no activity", async () => {
    const before = await activityCount(fixture.institutionId);
    await expect(planEntry(fixture.ctx.VOLUNTEER)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await activityCount(fixture.institutionId)).toBe(before);
  });

  it("lets a viewer read the calendar without managing it", async () => {
    await planEntry(fixture.ctx.OWNER, { title: "Visible plan" });

    const { entries } = await listEditorialWindow(fixture.ctx.VIEWER, {});
    expect(entries.length).toBe(0);
    const unscheduled = await prisma.editorialEntry.findMany({ where: { institutionId: fixture.institutionId } });
    expect(unscheduled.length).toBe(1);
    await expect(planEntry(fixture.ctx.VIEWER, { title: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects a smuggled scope field instead of honouring it", async () => {
    const error = await planEntry(fixture.ctx.OWNER, {
      title: "Smuggled",
      institutionId: "00000000-0000-4000-8000-000000000000",
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(422);
    expect(JSON.stringify((error as AppError).fieldErrors)).toContain("institutionId");
    expect(await prisma.editorialEntry.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });

  it("cannot see or act on another institution's entry", async () => {
    const other = await createFixture();
    const foreign = await planEntry(other.ctx.OWNER, { title: "Other institution plan" });

    await expect(
      scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: foreign.id, date: dayFromNow(3), time: "09:00" }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(getEditorialEntryDetail(fixture.ctx.OWNER, foreign.id)).resolves.toBeNull();
    expect(await activityCount(fixture.institutionId, "editorial.scheduled")).toBe(0);
  });

  it("confines a department lead to their own department", async () => {
    const soundEntry = await planEntry(fixture.ctx.OWNER, {
      title: "Sound desk feature",
      departmentId: fixture.departments.sound,
    });

    await expect(
      scheduleEditorialEntry(fixture.ctx.DEPARTMENT_LEAD, {
        entryId: soundEntry.id,
        date: dayFromNow(3),
        time: "09:00",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      planEntry(fixture.ctx.DEPARTMENT_LEAD, { title: "Cross-department", departmentId: fixture.departments.sound }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("grants a slot to an approved record and records the schedule", async () => {
    const entry = await planEntry(fixture.ctx.OWNER, { mediaAssetId: approvedAssetId });
    const day = dayFromNow(5);

    const scheduled = await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, date: day, time: "09:00" });

    expect(scheduled.status).toBe("SCHEDULED");
    expect(scheduled.scheduledFor?.toISOString()).toBe(`${day}T08:00:00.000Z`);
    expect(await activityCount(fixture.institutionId, "editorial.scheduled")).toBe(1);
  });

  it("refuses to schedule an unapproved media record", async () => {
    const entry = await planEntry(fixture.ctx.OWNER, { mediaAssetId: draftAssetId });

    const error = await scheduleEditorialEntry(fixture.ctx.OWNER, {
      entryId: entry.id,
      date: dayFromNow(4),
      time: "10:00",
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).message).toContain("approved");
    const persisted = await prisma.editorialEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(persisted.status).toBe("PLANNED");
    expect(persisted.scheduledFor).toBeNull();
  });

  it("refuses a slot in the past", async () => {
    const entry = await planEntry(fixture.ctx.OWNER);
    await expect(
      scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, date: "2020-01-01", time: "09:00" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a channel slot that is already held", async () => {
    const day = dayFromNow(6);
    const first = await planEntry(fixture.ctx.OWNER, { title: "First social post", channel: "SOCIAL" });
    const second = await planEntry(fixture.ctx.OWNER, { title: "Second social post", channel: "SOCIAL" });
    const otherChannel = await planEntry(fixture.ctx.OWNER, { title: "Newsletter", channel: "NEWSLETTER" });

    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: first.id, date: day, time: "18:00" });

    await expect(
      scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: second.id, date: day, time: "18:00" }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: otherChannel.id, date: day, time: "18:00" }),
    ).resolves.toMatchObject({ status: "SCHEDULED", channel: "NEWSLETTER" });
  });

  it("returns a scheduled entry to planning and clears the slot", async () => {
    const entry = await planEntry(fixture.ctx.OWNER);
    const day = dayFromNow(7);
    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, date: day, time: "07:30" });

    const unscheduled = await unscheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id });
    expect(unscheduled.status).toBe("PLANNED");
    expect(unscheduled.scheduledFor).toBeNull();
    expect(await activityCount(fixture.institutionId, "editorial.unscheduled")).toBe(1);

    await expect(unscheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("publishes only a scheduled entry and records whether it was early", async () => {
    const day = dayFromNow(8);
    const entry = await planEntry(fixture.ctx.OWNER, { mediaAssetId: approvedAssetId });

    await expect(publishEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id })).rejects.toBeInstanceOf(ConflictError);

    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, date: day, time: "12:00" });
    const published = await publishEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id });

    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).not.toBeNull();

    const activity = await prisma.activityEvent.findFirstOrThrow({
      where: { institutionId: fixture.institutionId, action: "editorial.published" },
    });
    expect((activity.metadata as { early?: boolean } | null)?.early).toBe(true);
  });

  it("re-checks approval at publication, because approval can be withdrawn", async () => {
    const day = dayFromNow(9);
    const entry = await planEntry(fixture.ctx.OWNER, { mediaAssetId: approvedAssetId });
    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, date: day, time: "09:00" });

    await prisma.mediaAsset.update({ where: { id: approvedAssetId }, data: { lifecycle: "ORIGINAL" } });

    await expect(publishEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id })).rejects.toBeInstanceOf(ConflictError);
    const persisted = await prisma.editorialEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(persisted.status).toBe("SCHEDULED");
  });

  it("requires an auditable reason to cancel, and never cancels a published entry", async () => {
    const entry = await planEntry(fixture.ctx.OWNER);
    const shortReason = await cancelEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, reason: "no" }).catch(
      (caught: unknown) => caught,
    );
    expect(shortReason).toBeInstanceOf(AppError);
    expect((shortReason as AppError).status).toBe(422);

    const cancelled = await cancelEditorialEntry(fixture.ctx.OWNER, {
      entryId: entry.id,
      reason: "Superseded by the new service format",
    });
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(cancelled.decisionNote).toBe("Superseded by the new service format");
    expect(await activityCount(fixture.institutionId, "editorial.cancelled")).toBe(1);

    const publishedDay = dayFromNow(10);
    const publishedEntry = await planEntry(fixture.ctx.OWNER, { title: "Already out" });
    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: publishedEntry.id, date: publishedDay, time: "09:00" });
    await publishEditorialEntry(fixture.ctx.OWNER, { entryId: publishedEntry.id });

    await expect(
      cancelEditorialEntry(fixture.ctx.OWNER, {
        entryId: publishedEntry.id,
        reason: "Trying to remove published work",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("blocks a channel change on a scheduled entry but allows it while planning", async () => {
    const entry = await planEntry(fixture.ctx.OWNER, { channel: "SOCIAL" });
    const updated = await updateEditorialEntry(fixture.ctx.OWNER, {
      entryId: entry.id,
      title: "Renamed recap",
      channel: "YOUTUBE",
    });
    expect(updated.channel).toBe("YOUTUBE");

    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, date: dayFromNow(11), time: "09:00" });
    await expect(
      updateEditorialEntry(fixture.ctx.OWNER, { entryId: entry.id, title: "Renamed again", channel: "SOCIAL" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("returns only the entries inside the requested window, with filters applied", async () => {
    const insideA = await planEntry(fixture.ctx.OWNER, { title: "Inside A", channel: "SOCIAL" });
    const insideB = await planEntry(fixture.ctx.OWNER, { title: "Inside B", channel: "YOUTUBE" });
    const outside = await planEntry(fixture.ctx.OWNER, { title: "Outside", channel: "SOCIAL" });

    const from = dayFromNow(20);
    const to = dayFromNow(26);
    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: insideA.id, date: dayFromNow(20), time: "09:00" });
    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: insideB.id, date: dayFromNow(26), time: "09:00" });
    await scheduleEditorialEntry(fixture.ctx.OWNER, { entryId: outside.id, date: dayFromNow(27), time: "09:00" });

    const { window, entries } = await listEditorialWindow(fixture.ctx.OWNER, { from, to });
    expect(window.fromDay).toBe(from);
    expect(window.toDay).toBe(to);
    expect(entries.map((entry) => entry.title).sort()).toEqual(["Inside A", "Inside B"]);

    const socialOnly = await listEditorialWindow(fixture.ctx.OWNER, { from, to, channel: "SOCIAL" });
    expect(socialOnly.entries.map((entry) => entry.title)).toEqual(["Inside A"]);

    const publishedOnly = await listEditorialWindow(fixture.ctx.OWNER, { from, to, status: "PUBLISHED" });
    expect(publishedOnly.entries).toEqual([]);
  });
});
