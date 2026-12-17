import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError } from "@/lib/errors";
import { createArchiveRecord, getArchiveDetail, searchArchive } from "@/lib/domain/archive";
import { getOverview } from "@/lib/domain/overview";
import { createTask } from "@/lib/domain/tasks";
import { createEquipment } from "@/lib/domain/equipment";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

describe("overview metrics", () => {
  it("derives counts from persisted records", async () => {
    const empty = await getOverview(fixture.ctx.OWNER);
    expect(empty.counts.services).toBe(1);
    expect(empty.counts.equipment).toBe(3);
    expect(empty.openTasks).toBe(0);

    await createTask(fixture.ctx.ADMIN, {
      title: "Prepare slides",
      serviceId: fixture.serviceId,
      priority: "NORMAL",
      status: "TODO",
    });
    await createEquipment(fixture.ctx.ADMIN, {
      assetTag: "OV-01",
      name: "Overview camera",
      category: "Camera",
      condition: "NEEDS_REPAIR",
    });

    const populated = await getOverview(fixture.ctx.OWNER);
    expect(populated.openTasks).toBe(1);
    expect(populated.taskSummary.TODO).toBe(1);
    expect(populated.counts.equipment).toBe(4);
    expect(populated.equipmentSummary.NEEDS_REPAIR).toBe(1);
    expect(populated.nextService?.id).toBe(fixture.serviceId);
  });
});

describe("institutional archive", () => {
  it("creates a searchable record without a file and records activity", async () => {
    const record = await createArchiveRecord(
      fixture.ctx.ADMIN,
      {
        title: "Board decision on livestream",
        category: "DECISION",
        recordDate: "2026-11-01",
        referenceCode: "T-DEC-1",
        tags: "decision, livestream",
        description: "Approved the livestream upgrade.",
      },
      null,
    );

    expect(record.storageKey).toBeNull();
    expect(record.institutionId).toBe(fixture.institutionId);
    expect(await activityCount(fixture.institutionId, "archive.created")).toBe(1);

    const results = await searchArchive(fixture.ctx.OWNER, { q: "livestream" });
    expect(results.map((row) => row.id)).toContain(record.id);

    expect(await getArchiveDetail(fixture.ctx.OWNER, record.id)).not.toBeNull();
  });

  it("rejects duplicate reference codes", async () => {
    const input = {
      title: "Policy manual",
      category: "POLICY_MANUAL",
      recordDate: "2026-10-01",
      referenceCode: "T-POL-1",
    };
    await createArchiveRecord(fixture.ctx.ADMIN, input, null);
    await expect(createArchiveRecord(fixture.ctx.ADMIN, input, null)).rejects.toBeInstanceOf(ConflictError);
  });

  it("cannot read archive records across institutions", async () => {
    const record = await createArchiveRecord(
      fixture.ctx.ADMIN,
      { title: "Service record", category: "SERVICE", recordDate: "2026-10-01" },
      null,
    );
    const other = await createFixture();
    expect(await getArchiveDetail(other.ctx.OWNER, record.id)).toBeNull();
    expect(await searchArchive(other.ctx.OWNER, { q: "Service record" })).toHaveLength(0);
  });
});
