import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";
import { bucketCountFor, measureSeries, seriesBuckets } from "@/lib/domain/report-series";

export type ReportWindow = { days: number; from: Date; to: Date };

/** A nullable timestamp column, narrowed to the instants the filter guarantees are set. */
function completedInstants(values: readonly (Date | null)[]): Date[] {
  return values.filter((value): value is Date => value !== null);
}

export function reportWindow(days: number): ReportWindow {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { days, from, to };
}

export async function getOperationalReports(ctx: AuthContext, days = 90) {
  const window = reportWindow(days);

  const [
    services,
    equipmentConditions,
    custodyStates,
    incidents,
    assignments,
    mediaLifecycle,
    mediaPublishing,
    trainingCompleted,
    activeVolunteers,
    mediaApproved,
    mediaPublished,
    overdueTasks,
    blockedTasks,
    unassignedTasks,
    unconfirmedAssignments,
    mediaInReview,
    mediaApprovedWaiting,
    equipmentNeedsRepair,
    overdueCustody,
    maintenanceRecords,
    completedWithoutArchive,
    taskCompletions,
    mediaApprovals,
    mediaPublications,
  ] = await Promise.all([
    prisma.service.findMany({
      where: { institutionId: ctx.institution.id, startsAt: { gte: window.from, lte: window.to } },
      select: {
        id: true,
        title: true,
        startsAt: true,
        status: true,
        tasks: { select: { status: true } },
        _count: { select: { assignments: true, equipment: true } },
      },
      orderBy: { startsAt: "asc" },
    }),
    prisma.equipment.groupBy({
      by: ["condition"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    prisma.equipment.groupBy({
      by: ["custodyStatus"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    prisma.incident.findMany({
      where: { institutionId: ctx.institution.id, occurredAt: { gte: window.from, lte: window.to } },
      select: {
        id: true,
        title: true,
        severity: true,
        status: true,
        occurredAt: true,
        equipment: { select: { name: true, assetTag: true } },
      },
      orderBy: { occurredAt: "desc" },
    }),
    prisma.serviceAssignment.findMany({
      where: {
        institutionId: ctx.institution.id,
        service: { startsAt: { gte: window.from, lte: window.to } },
      },
      select: {
        id: true,
        status: true,
        position: true,
        volunteer: { select: { id: true, fullName: true } },
        service: { select: { id: true, title: true, startsAt: true } },
      },
    }),
    prisma.mediaAsset.groupBy({
      by: ["lifecycle"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    prisma.mediaAsset.groupBy({
      by: ["publishingStatus"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    prisma.trainingRecord.count({
      where: {
        institutionId: ctx.institution.id,
        status: "COMPLETED",
        completedAt: { gte: window.from, lte: window.to },
      },
    }),
    prisma.volunteerProfile.count({ where: { institutionId: ctx.institution.id, isActive: true } }),
    prisma.mediaAsset.count({
      where: { institutionId: ctx.institution.id, approvedAt: { gte: window.from, lte: window.to } },
    }),
    prisma.mediaAsset.count({
      where: {
        institutionId: ctx.institution.id,
        publishingStatus: "PUBLISHED",
        publishedAt: { gte: window.from, lte: window.to },
      },
    }),
    prisma.productionTask.count({
      where: { institutionId: ctx.institution.id, status: { not: "COMPLETED" }, dueAt: { lt: new Date() } },
    }),
    prisma.productionTask.count({ where: { institutionId: ctx.institution.id, status: "BLOCKED" } }),
    prisma.productionTask.count({
      where: {
        institutionId: ctx.institution.id,
        status: { not: "COMPLETED" },
        assigneeMembershipId: null,
        assigneeVolunteerId: null,
      },
    }),
    prisma.serviceAssignment.count({
      where: { institutionId: ctx.institution.id, service: { startsAt: { gte: new Date() } }, status: "ASSIGNED" },
    }),
    prisma.mediaAsset.count({ where: { institutionId: ctx.institution.id, lifecycle: "REVIEW" } }),
    prisma.mediaAsset.count({ where: { institutionId: ctx.institution.id, lifecycle: "APPROVED" } }),
    prisma.equipment.count({ where: { institutionId: ctx.institution.id, condition: "NEEDS_REPAIR" } }),
    prisma.equipmentCustody.count({
      where: { institutionId: ctx.institution.id, returnedAt: null, dueAt: { lt: new Date() } },
    }),
    prisma.maintenanceRecord.findMany({
      where: { institutionId: ctx.institution.id, createdAt: { gte: window.from, lte: window.to } },
      select: {
        id: true,
        title: true,
        status: true,
        performedAt: true,
        cost: true,
        equipment: { select: { id: true, name: true, assetTag: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    prisma.service.count({
      where: {
        institutionId: ctx.institution.id,
        status: "COMPLETED",
        startsAt: { gte: window.from, lte: window.to },
        archives: { none: {} },
      },
    }),
    prisma.productionTask.findMany({
      where: {
        institutionId: ctx.institution.id,
        completedAt: { gte: window.from, lte: window.to },
      },
      select: { completedAt: true },
    }),
    prisma.mediaAsset.findMany({
      where: { institutionId: ctx.institution.id, approvedAt: { gte: window.from, lte: window.to } },
      select: { approvedAt: true },
    }),
    prisma.mediaAsset.findMany({
      where: { institutionId: ctx.institution.id, publishedAt: { gte: window.from, lte: window.to } },
      select: { publishedAt: true },
    }),
  ]);

  const serviceRows = services.map((service) => {
    const totalTasks = service.tasks.length;
    const completedTasks = service.tasks.filter((task) => task.status === "COMPLETED").length;
    return {
      id: service.id,
      title: service.title,
      startsAt: service.startsAt,
      status: service.status,
      totalTasks,
      completedTasks,
      completionRate: totalTasks === 0 ? null : Math.round((completedTasks / totalTasks) * 100),
      volunteers: service._count.assignments,
      equipment: service._count.equipment,
    };
  });

  const totalTasks = serviceRows.reduce((sum, row) => sum + row.totalTasks, 0);
  const completedTasks = serviceRows.reduce((sum, row) => sum + row.completedTasks, 0);

  const participation = new Map<
    string,
    { id: string; name: string; assignments: number; confirmed: number; completed: number; positions: Set<string> }
  >();
  for (const assignment of assignments) {
    const entry = participation.get(assignment.volunteer.id) ?? {
      id: assignment.volunteer.id,
      name: assignment.volunteer.fullName,
      assignments: 0,
      confirmed: 0,
      completed: 0,
      positions: new Set<string>(),
    };
    entry.assignments += 1;
    if (assignment.status === "CONFIRMED") entry.confirmed += 1;
    if (assignment.status === "COMPLETED") entry.completed += 1;
    entry.positions.add(assignment.position);
    participation.set(assignment.volunteer.id, entry);
  }

  const participationRows = [...participation.values()]
    .map((entry) => ({ ...entry, positions: [...entry.positions] }))
    .sort((a, b) => b.assignments - a.assignments);

  const incidentsBySeverity = incidents.reduce<Record<string, number>>((accumulator, incident) => {
    accumulator[incident.severity] = (accumulator[incident.severity] ?? 0) + 1;
    return accumulator;
  }, {});

  const incidentsByEquipment = new Map<string, { name: string; assetTag: string; count: number }>();
  for (const incident of incidents) {
    if (!incident.equipment) continue;
    const key = incident.equipment.assetTag;
    const entry = incidentsByEquipment.get(key) ?? {
      name: incident.equipment.name,
      assetTag: incident.equipment.assetTag,
      count: 0,
    };
    entry.count += 1;
    incidentsByEquipment.set(key, entry);
  }

  const timeZone = ctx.institution.timezone;
  const buckets = seriesBuckets(window.from, window.to, timeZone, bucketCountFor(days));
  const series = {
    timeZone,
    buckets: buckets.map((bucket, index) => ({ index, ...bucket })),
    measures: [
      measureSeries(
        "services",
        "Services held",
        "services",
        services.map((row) => row.startsAt),
        window.from,
        window.to,
        timeZone,
        buckets,
      ),
      measureSeries(
        "tasksCompleted",
        "Tasks completed",
        "tasks",
        completedInstants(taskCompletions.map((row) => row.completedAt)),
        window.from,
        window.to,
        timeZone,
        buckets,
      ),
      measureSeries(
        "mediaApproved",
        "Media approved",
        "assets",
        completedInstants(mediaApprovals.map((row) => row.approvedAt)),
        window.from,
        window.to,
        timeZone,
        buckets,
      ),
      measureSeries(
        "mediaPublished",
        "Media published",
        "assets",
        completedInstants(mediaPublications.map((row) => row.publishedAt)),
        window.from,
        window.to,
        timeZone,
        buckets,
      ),
      measureSeries(
        "incidents",
        "Incidents reported",
        "incidents",
        incidents.map((row) => row.occurredAt),
        window.from,
        window.to,
        timeZone,
        buckets,
      ),
    ],
  };

  return {
    window,
    series,
    services: serviceRows,
    serviceSummary: {
      count: serviceRows.length,
      completedServices: serviceRows.filter((row) => row.status === "COMPLETED").length,
      totalTasks,
      completedTasks,
      completionRate: totalTasks === 0 ? null : Math.round((completedTasks / totalTasks) * 100),
    },
    equipment: {
      conditions: equipmentConditions.map((row) => ({ condition: row.condition, count: row._count._all })),
      custody: custodyStates.map((row) => ({ status: row.custodyStatus, count: row._count._all })),
    },
    incidents: {
      total: incidents.length,
      open: incidents.filter((incident) => incident.status !== "RESOLVED").length,
      bySeverity: incidentsBySeverity,
      byEquipment: [...incidentsByEquipment.values()].sort((a, b) => b.count - a.count),
      recent: incidents.slice(0, 10),
    },
    volunteers: {
      active: activeVolunteers,
      participating: participationRows.length,
      participation: participationRows,
      trainingCompleted,
    },
    media: {
      lifecycle: mediaLifecycle.map((row) => ({ lifecycle: row.lifecycle, count: row._count._all })),
      publishing: mediaPublishing.map((row) => ({ status: row.publishingStatus, count: row._count._all })),
      approved: mediaApproved,
      published: mediaPublished,
    },
    outstanding: {
      overdueTasks,
      blockedTasks,
      unassignedTasks,
      unconfirmedAssignments,
      mediaInReview,
      mediaApprovedWaiting,
      equipmentNeedsRepair,
      overdueCustody,
      completedWithoutArchive,
    },
    maintenance: {
      records: maintenanceRecords.map((record) => ({
        id: record.id,
        title: record.title,
        status: record.status,
        performedAt: record.performedAt,
        cost: record.cost === null ? null : Number(record.cost),
        equipment: record.equipment,
      })),
      scheduled: maintenanceRecords.filter((record) => record.status === "SCHEDULED").length,
      inProgress: maintenanceRecords.filter((record) => record.status === "IN_PROGRESS").length,
      completed: maintenanceRecords.filter((record) => record.status === "COMPLETED").length,
      recordedCost: maintenanceRecords.reduce((sum, record) => sum + (record.cost ? Number(record.cost) : 0), 0),
    },
    unavailable: [
      "Attendance, giving and streaming analytics are not collected by Church Media OS.",
      "Volunteer hours are not tracked; participation is measured by recorded assignments.",
      "Maintenance cost totals include only records where a cost was entered.",
      "A trend compares the window's second half with its first half; a window with no observations in its first half reports UNKNOWN, not 0%.",
      "The series counts events that happened in the window. It is not a forecast and holds no seasonality model.",
    ],
  };
}

export type OperationalReports = Awaited<ReturnType<typeof getOperationalReports>>;
