import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { getOperationalReports } from "@/lib/domain/reports";
import { createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const DAY = 86_400_000;
const WINDOW_DAYS = 90;

let fixture: Fixture;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY);
}

async function serviceAt(ctx: Fixture["ctx"]["OWNER"], when: Date, title = "Sunday service") {
  return prisma.service.create({
    data: {
      institutionId: ctx.institution.id,
      title,
      startsAt: when,
      venue: "Main Hall",
      status: "PLANNED",
      createdById: ctx.user.id,
    },
  });
}

async function taskCompletedAt(ctx: Fixture["ctx"]["OWNER"], when: Date) {
  return prisma.productionTask.create({
    data: {
      institutionId: ctx.institution.id,
      title: "Edit the recap",
      status: "COMPLETED",
      completedAt: when,
    },
  });
}

async function asset(ctx: Fixture["ctx"]["OWNER"], dates: { approvedAt?: Date; publishedAt?: Date }) {
  return prisma.mediaAsset.create({
    data: {
      institutionId: ctx.institution.id,
      title: "Sunday recap",
      originalFilename: "sunday-recap.mp4",
      mediaType: "VIDEO",
      uploadedById: ctx.user.id,
      lifecycle: dates.approvedAt ? "APPROVED" : "ORIGINAL",
      publishingStatus: dates.publishedAt ? "PUBLISHED" : "UNPUBLISHED",
      approvedAt: dates.approvedAt ?? null,
      publishedAt: dates.publishedAt ?? null,
    },
  });
}

async function incidentAt(ctx: Fixture["ctx"]["OWNER"], when: Date) {
  return prisma.incident.create({
    data: {
      institutionId: ctx.institution.id,
      title: "Camera fell",
      description: "The tripod collapsed during rehearsal.",
      occurredAt: when,
      reportedById: ctx.user.id,
    },
  });
}

function measure(report: Awaited<ReturnType<typeof getOperationalReports>>, key: string) {
  const found = report.series.measures.find((entry) => entry.key === key);
  if (!found) throw new Error(`no series for "${key}"`);
  return found;
}

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

describe("operational report series", () => {
  it("keeps every series total equal to the aggregate it explains", async () => {
    await serviceAt(fixture.ctx.OWNER, daysAgo(10));
    await serviceAt(fixture.ctx.OWNER, daysAgo(20));
    await serviceAt(fixture.ctx.OWNER, daysAgo(200));

    await taskCompletedAt(fixture.ctx.OWNER, daysAgo(5));
    await taskCompletedAt(fixture.ctx.OWNER, daysAgo(15));
    await taskCompletedAt(fixture.ctx.OWNER, daysAgo(25));

    await asset(fixture.ctx.OWNER, { approvedAt: daysAgo(12), publishedAt: daysAgo(11) });
    await asset(fixture.ctx.OWNER, { approvedAt: daysAgo(30) });
    await incidentAt(fixture.ctx.OWNER, daysAgo(7));

    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);

    expect(measure(report, "services").total).toBe(report.serviceSummary.count);
    expect(measure(report, "services").total).toBe(2);
    expect(measure(report, "tasksCompleted").total).toBe(3);
    expect(measure(report, "mediaApproved").total).toBe(2);
    expect(measure(report, "mediaPublished").total).toBe(1);
    expect(measure(report, "incidents").total).toBe(1);

    for (const entry of report.series.measures) {
      expect(entry.buckets.reduce((sum, count) => sum + count, 0)).toBe(entry.total);
      expect(entry.trend.previous + entry.trend.current).toBe(entry.total);
    }
  });

  it("compares the window's second half with its first", async () => {
    await serviceAt(fixture.ctx.OWNER, daysAgo(80));
    await serviceAt(fixture.ctx.OWNER, daysAgo(20));
    await serviceAt(fixture.ctx.OWNER, daysAgo(10));
    await serviceAt(fixture.ctx.OWNER, daysAgo(5));

    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);
    const services = measure(report, "services");

    expect(services.trend.previous).toBe(1);
    expect(services.trend.current).toBe(3);
    expect(services.trend.direction).toBe("UP");
    expect(services.trend.percentChange).toBe(200);
  });

  it("reports an unknown trend, not a zero change, when the first half is empty", async () => {
    await serviceAt(fixture.ctx.OWNER, daysAgo(10));
    await serviceAt(fixture.ctx.OWNER, daysAgo(5));

    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);
    const services = measure(report, "services");

    expect(services.total).toBe(2);
    expect(services.trend.previous).toBe(0);
    expect(services.trend.direction).toBe("UNKNOWN");
    expect(services.trend.percentChange).toBeNull();
    expect(services.trend.basis).toBe("zero_baseline");
  });

  it("never counts another institution's records", async () => {
    const other = await createFixture();
    await serviceAt(other.ctx.OWNER, daysAgo(10), "Their service");
    await taskCompletedAt(other.ctx.OWNER, daysAgo(10));
    await asset(other.ctx.OWNER, { approvedAt: daysAgo(10), publishedAt: daysAgo(9) });
    await incidentAt(other.ctx.OWNER, daysAgo(10));

    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);

    for (const entry of report.series.measures) {
      expect(entry.total).toBe(0);
    }
    expect(report.serviceSummary.count).toBe(0);
  });

  it("does not count a record that falls outside the window", async () => {
    await serviceAt(fixture.ctx.OWNER, daysAgo(200));
    await taskCompletedAt(fixture.ctx.OWNER, daysAgo(200));
    await asset(fixture.ctx.OWNER, { approvedAt: daysAgo(200), publishedAt: daysAgo(200) });
    await incidentAt(fixture.ctx.OWNER, daysAgo(200));

    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);

    for (const entry of report.series.measures) {
      expect(entry.total).toBe(0);
    }
  });

  it("draws contiguous buckets that start and end on the window's own days", async () => {
    const report = await getOperationalReports(fixture.ctx.OWNER, 30);
    const { buckets, timeZone } = report.series;

    expect(buckets.length).toBe(5);
    expect(buckets[0].fromDay).toBe(
      new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
        report.window.from,
      ),
    );
    for (let index = 1; index < buckets.length; index += 1) {
      expect(buckets[index].index).toBe(index);
      expect(buckets[index].fromDay > buckets[index - 1].toDay).toBe(true);
    }
  });

  it("declares exactly the measures it computes, so a silent change is visible", async () => {
    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);
    expect(report.series.measures.map((entry) => entry.key)).toEqual([
      "services",
      "tasksCompleted",
      "mediaApproved",
      "mediaPublished",
      "incidents",
    ]);
    expect(new Set(report.series.measures.map((entry) => entry.key)).size).toBe(5);
  });

  it("counts an approved asset once, in approvals, until it is published", async () => {
    await asset(fixture.ctx.OWNER, { approvedAt: daysAgo(3) });

    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);
    expect(measure(report, "mediaApproved").total).toBe(1);
    expect(measure(report, "mediaPublished").total).toBe(0);
  });

  it("declares the series is not a forecast and that an empty baseline is unknown", async () => {
    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);
    const declared = report.unavailable.join(" ");
    expect(declared).toContain("UNKNOWN, not 0%");
    expect(declared).toContain("not a forecast");
  });

  it("returns an all-zero series for an institution with no records", async () => {
    const report = await getOperationalReports(fixture.ctx.OWNER, WINDOW_DAYS);
    expect(report.series.measures).toHaveLength(5);
    for (const entry of report.series.measures) {
      expect(entry.total).toBe(0);
      expect(entry.buckets.every((count) => count === 0)).toBe(true);
      expect(entry.trend.direction).toBe("UNKNOWN");
    }
  });
});
