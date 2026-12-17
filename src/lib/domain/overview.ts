import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";

export async function getOverview(ctx: AuthContext) {
  const now = new Date();
  const institutionId = ctx.institution.id;

  const [
    upcomingServices,
    taskGroups,
    overdueTasks,
    equipmentConditions,
    custodyStates,
    activeVolunteers,
    upcomingAssignments,
    recentMedia,
    openIncidents,
    recentActivity,
    mediaAwaitingReview,
  ] = await Promise.all([
    prisma.service.findMany({
      where: {
        institutionId,
        status: { not: "CANCELLED" },
        OR: [{ startsAt: { gte: now } }, { status: "IN_PROGRESS" }],
      },
      include: {
        tasks: { select: { id: true, status: true, title: true, priority: true } },
        department: true,
        _count: { select: { assignments: true, equipment: true, media: true } },
      },
      orderBy: { startsAt: "asc" },
      take: 4,
    }),
    prisma.productionTask.groupBy({
      by: ["status"],
      where: { institutionId },
      _count: { _all: true },
    }),
    prisma.productionTask.count({
      where: { institutionId, status: { not: "COMPLETED" }, dueAt: { lt: now } },
    }),
    prisma.equipment.groupBy({
      by: ["condition"],
      where: { institutionId },
      _count: { _all: true },
    }),
    prisma.equipment.groupBy({
      by: ["custodyStatus"],
      where: { institutionId },
      _count: { _all: true },
    }),
    prisma.volunteerProfile.count({ where: { institutionId, isActive: true } }),
    prisma.serviceAssignment.count({
      where: { institutionId, service: { startsAt: { gte: now } }, status: { in: ["ASSIGNED", "CONFIRMED"] } },
    }),
    prisma.mediaAsset.findMany({
      where: { institutionId },
      include: {
        uploadedBy: { select: { displayName: true } },
        service: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    prisma.incident.findMany({
      where: { institutionId, status: { not: "RESOLVED" } },
      include: {
        equipment: { select: { id: true, name: true, assetTag: true } },
        service: { select: { id: true, title: true } },
      },
      orderBy: [{ severity: "desc" }, { occurredAt: "desc" }],
      take: 4,
    }),
    prisma.activityEvent.findMany({
      where: { institutionId },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    prisma.mediaAsset.count({ where: { institutionId, lifecycle: { in: ["ORIGINAL", "REVIEW"] } } }),
  ]);

  const taskSummary = {
    TODO: taskGroups.find((group) => group.status === "TODO")?._count._all ?? 0,
    IN_PROGRESS: taskGroups.find((group) => group.status === "IN_PROGRESS")?._count._all ?? 0,
    BLOCKED: taskGroups.find((group) => group.status === "BLOCKED")?._count._all ?? 0,
    COMPLETED: taskGroups.find((group) => group.status === "COMPLETED")?._count._all ?? 0,
  };

  const equipmentSummary = {
    GOOD: equipmentConditions.find((row) => row.condition === "GOOD")?._count._all ?? 0,
    FAIR: equipmentConditions.find((row) => row.condition === "FAIR")?._count._all ?? 0,
    NEEDS_REPAIR: equipmentConditions.find((row) => row.condition === "NEEDS_REPAIR")?._count._all ?? 0,
    RETIRED: equipmentConditions.find((row) => row.condition === "RETIRED")?._count._all ?? 0,
    checkedOut: custodyStates.find((row) => row.custodyStatus === "CHECKED_OUT")?._count._all ?? 0,
    total: equipmentConditions.reduce((sum, row) => sum + row._count._all, 0),
  };

  return {
    nextService: upcomingServices[0] ?? null,
    upcomingServices,
    taskSummary,
    openTasks: taskSummary.TODO + taskSummary.IN_PROGRESS + taskSummary.BLOCKED,
    overdueTasks,
    equipmentSummary,
    volunteers: { active: activeVolunteers, upcomingAssignments },
    recentMedia,
    openIncidents,
    recentActivity,
    mediaAwaitingReview,
    counts: {
      services: await prisma.service.count({ where: { institutionId } }),
      equipment: equipmentSummary.total,
      media: await prisma.mediaAsset.count({ where: { institutionId } }),
      archives: await prisma.archiveRecord.count({ where: { institutionId } }),
    },
  };
}

export type Overview = Awaited<ReturnType<typeof getOverview>>;
