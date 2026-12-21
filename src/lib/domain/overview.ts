import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";

export type AttentionSeverity = "critical" | "warning" | "info";

export type AttentionItem = {
  id: string;
  severity: AttentionSeverity;
  title: string;
  detail: string;
  href: string;
  action: string;
  count: number;
};

export type ReadinessComponent = {
  key: string;
  label: string;
  done: number;
  total: number;
  state: "complete" | "partial" | "missing" | "blocked";
  href: string;
  detail: string;
};

const SEVERITY_RANK: Record<AttentionSeverity, number> = { critical: 0, warning: 1, info: 2 };

export async function getOverview(ctx: AuthContext) {
  const now = new Date();
  const institutionId = ctx.institution.id;
  const horizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

  const [
    upcomingServices,
    taskGroups,
    overdueTasks,
    blockedTasks,
    equipmentConditions,
    custodyStates,
    overdueCustody,
    activeVolunteers,
    onCallVolunteers,
    upcomingAssignments,
    unconfirmedAssignments,
    mediaLifecycle,
    recentMedia,
    mediaQueue,
    openIncidents,
    recentActivity,
    recentCompletions,
    completedWithoutArchive,
  ] = await Promise.all([
    prisma.service.findMany({
      where: {
        institutionId,
        status: { not: "CANCELLED" },
        OR: [{ startsAt: { gte: now } }, { status: "IN_PROGRESS" }],
      },
      include: {
        department: true,
        tasks: {
          select: {
            id: true,
            status: true,
            title: true,
            priority: true,
            dueAt: true,
            assigneeMembershipId: true,
            assigneeVolunteerId: true,
          },
        },
        assignments: { select: { id: true, status: true, position: true } },
        equipment: {
          select: {
            equipment: { select: { id: true, name: true, assetTag: true, condition: true, custodyStatus: true } },
          },
        },
        media: { select: { id: true, lifecycle: true, title: true } },
        _count: { select: { assignments: true, equipment: true, media: true } },
      },
      orderBy: { startsAt: "asc" },
      take: 5,
    }),
    prisma.productionTask.groupBy({
      by: ["status"],
      where: { institutionId },
      _count: { _all: true },
    }),
    prisma.productionTask.count({
      where: { institutionId, status: { not: "COMPLETED" }, dueAt: { lt: now } },
    }),
    prisma.productionTask.count({ where: { institutionId, status: "BLOCKED" } }),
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
    prisma.equipmentCustody.count({
      where: { institutionId, returnedAt: null, dueAt: { lt: now } },
    }),
    prisma.volunteerProfile.count({ where: { institutionId, isActive: true } }),
    prisma.volunteerProfile.count({ where: { institutionId, isActive: true, availability: "ON_CALL" } }),
    prisma.serviceAssignment.count({
      where: { institutionId, service: { startsAt: { gte: now } }, status: { in: ["ASSIGNED", "CONFIRMED"] } },
    }),
    prisma.serviceAssignment.count({
      where: { institutionId, service: { startsAt: { gte: now } }, status: "ASSIGNED" },
    }),
    prisma.mediaAsset.groupBy({
      by: ["lifecycle"],
      where: { institutionId },
      _count: { _all: true },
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
    prisma.mediaAsset.findMany({
      where: { institutionId, lifecycle: { in: ["ORIGINAL", "REVIEW", "APPROVED"] } },
      include: { service: { select: { id: true, title: true } } },
      orderBy: { updatedAt: "asc" },
      take: 6,
    }),
    prisma.incident.findMany({
      where: { institutionId, status: { not: "RESOLVED" } },
      include: {
        equipment: { select: { id: true, name: true, assetTag: true } },
        service: { select: { id: true, title: true } },
      },
      orderBy: [{ severity: "desc" }, { occurredAt: "desc" }],
      take: 5,
    }),
    prisma.activityEvent.findMany({
      where: { institutionId },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    prisma.activityEvent.findMany({
      where: {
        institutionId,
        createdAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
        action: { in: ["task.completed", "media.approved", "media.published", "media.archived", "archive.created"] },
      },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.service.findMany({
      where: {
        institutionId,
        status: "COMPLETED",
        startsAt: { lt: now, gte: new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000) },
        archives: { none: {} },
      },
      select: { id: true, title: true, startsAt: true },
      orderBy: { startsAt: "desc" },
      take: 3,
    }),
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
    overdueCustody,
  };

  const mediaSummary = {
    ORIGINAL: mediaLifecycle.find((row) => row.lifecycle === "ORIGINAL")?._count._all ?? 0,
    REVIEW: mediaLifecycle.find((row) => row.lifecycle === "REVIEW")?._count._all ?? 0,
    APPROVED: mediaLifecycle.find((row) => row.lifecycle === "APPROVED")?._count._all ?? 0,
    PUBLISHED: mediaLifecycle.find((row) => row.lifecycle === "PUBLISHED")?._count._all ?? 0,
    ARCHIVED: mediaLifecycle.find((row) => row.lifecycle === "ARCHIVED")?._count._all ?? 0,
    total: mediaLifecycle.reduce((sum, row) => sum + row._count._all, 0),
  };

  const nextService = upcomingServices[0] ?? null;
  const readiness = nextService ? buildReadiness(nextService, now) : null;

  const attention: AttentionItem[] = [];

  const criticalIncidents = openIncidents.filter(
    (incident) => incident.severity === "CRITICAL" || incident.severity === "HIGH",
  );
  if (criticalIncidents.length > 0) {
    const first = criticalIncidents[0];
    attention.push({
      id: "incidents-high",
      severity: "critical",
      title: `${criticalIncidents.length} high-severity equipment ${criticalIncidents.length === 1 ? "incident is" : "incidents are"} open`,
      detail: first.equipment
        ? `${first.title} · ${first.equipment.name} (${first.equipment.assetTag})`
        : first.title,
      href: first.equipment ? `/equipment/${first.equipment.id}#incidents` : "/equipment#incidents",
      action: "Review incident",
      count: criticalIncidents.length,
    });
  }

  if (equipmentSummary.overdueCustody > 0) {
    attention.push({
      id: "custody-overdue",
      severity: "critical",
      title: `${equipmentSummary.overdueCustody} equipment ${equipmentSummary.overdueCustody === 1 ? "item is" : "items are"} past its return date`,
      detail: "Custody records with a due date that has passed and no return recorded.",
      href: "/equipment?custody=CHECKED_OUT",
      action: "Open custody",
      count: equipmentSummary.overdueCustody,
    });
  }

  if (overdueTasks > 0) {
    attention.push({
      id: "tasks-overdue",
      severity: "warning",
      title: `${overdueTasks} production ${overdueTasks === 1 ? "task is" : "tasks are"} past due`,
      detail: "Open work whose due date has passed without completion.",
      href: "/production?overdue=1",
      action: "Open production",
      count: overdueTasks,
    });
  }

  if (blockedTasks > 0) {
    attention.push({
      id: "tasks-blocked",
      severity: "warning",
      title: `${blockedTasks} production ${blockedTasks === 1 ? "task is" : "tasks are"} blocked`,
      detail: "Blocked work needs a decision or a dependency removed before the service.",
      href: "/production?status=BLOCKED",
      action: "Review blockers",
      count: blockedTasks,
    });
  }

  const imminent = upcomingServices.filter((service) => service.startsAt <= horizon);
  const noTeam = imminent.filter((service) => service.assignments.length === 0);
  if (noTeam.length > 0) {
    attention.push({
      id: "service-no-team",
      severity: "warning",
      title: `${noTeam.length} upcoming ${noTeam.length === 1 ? "service has" : "services have"} no volunteers assigned`,
      detail: noTeam.map((service) => service.title).slice(0, 2).join(" · "),
      href: `/services/${noTeam[0].id}`,
      action: "Assign the team",
      count: noTeam.length,
    });
  }

  const noEquipment = imminent.filter((service) => service.equipment.length === 0);
  if (noEquipment.length > 0) {
    attention.push({
      id: "service-no-equipment",
      severity: "warning",
      title: `${noEquipment.length} upcoming ${noEquipment.length === 1 ? "service has" : "services have"} no equipment allocated`,
      detail: "Allocate cameras, audio and streaming gear before the pre-production check.",
      href: `/services/${noEquipment[0].id}`,
      action: "Allocate equipment",
      count: noEquipment.length,
    });
  }

  const unconfirmedNext = nextService
    ? nextService.assignments.filter((assignment) => assignment.status === "ASSIGNED").length
    : 0;
  if (unconfirmedNext > 0) {
    attention.push({
      id: "assignments-unconfirmed",
      severity: "warning",
      title: `${unconfirmedNext} ${unconfirmedNext === 1 ? "volunteer has" : "volunteers have"} not confirmed for ${nextService?.title}`,
      detail: "Assignment is recorded but not yet confirmed by the volunteer.",
      href: `/services/${nextService?.id}`,
      action: "Confirm the team",
      count: unconfirmedNext,
    });
  }

  if (mediaSummary.REVIEW > 0) {
    attention.push({
      id: "media-review",
      severity: "warning",
      title: `${mediaSummary.REVIEW} media ${mediaSummary.REVIEW === 1 ? "asset is" : "assets are"} awaiting approval`,
      detail: "Review is complete only when a person with approval authority records a decision.",
      href: "/media?lifecycle=REVIEW",
      action: "Review media",
      count: mediaSummary.REVIEW,
    });
  }

  if (equipmentSummary.NEEDS_REPAIR > 0) {
    attention.push({
      id: "equipment-repair",
      severity: "warning",
      title: `${equipmentSummary.NEEDS_REPAIR} equipment ${equipmentSummary.NEEDS_REPAIR === 1 ? "item needs" : "items need"} repair`,
      detail: "Items marked as needing repair are not reliable for service readiness.",
      href: "/equipment?condition=NEEDS_REPAIR",
      action: "Open equipment",
      count: equipmentSummary.NEEDS_REPAIR,
    });
  }

  if (mediaSummary.APPROVED > 0) {
    attention.push({
      id: "media-approved-unpublished",
      severity: "info",
      title: `${mediaSummary.APPROVED} approved ${mediaSummary.APPROVED === 1 ? "asset has" : "assets have"} not been published`,
      detail: "Approval is not publication. Publish only when the output is ready for its audience.",
      href: "/media?lifecycle=APPROVED",
      action: "Open approved media",
      count: mediaSummary.APPROVED,
    });
  }

  if (mediaSummary.ORIGINAL > 0) {
    attention.push({
      id: "media-original",
      severity: "info",
      title: `${mediaSummary.ORIGINAL} original ${mediaSummary.ORIGINAL === 1 ? "asset is" : "assets are"} not yet submitted for review`,
      detail: "Originals are preserved as uploaded until a working copy enters review.",
      href: "/media?lifecycle=ORIGINAL",
      action: "Open originals",
      count: mediaSummary.ORIGINAL,
    });
  }

  if (completedWithoutArchive.length > 0) {
    attention.push({
      id: "archive-gap",
      severity: "info",
      title: `${completedWithoutArchive.length} completed ${completedWithoutArchive.length === 1 ? "service has" : "services have"} no archive record`,
      detail: "Institutional memory depends on a record being filed after the service.",
      href: `/services/${completedWithoutArchive[0].id}`,
      action: "File an archive record",
      count: completedWithoutArchive.length,
    });
  }

  attention.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.count - a.count);

  return {
    now,
    nextService,
    upcomingServices,
    readiness,
    attention,
    taskSummary,
    openTasks: taskSummary.TODO + taskSummary.IN_PROGRESS + taskSummary.BLOCKED,
    overdueTasks,
    blockedTasks,
    equipmentSummary,
    volunteers: {
      active: activeVolunteers,
      onCall: onCallVolunteers,
      upcomingAssignments,
      unconfirmedAssignments,
      unassignedUpcomingServices: noTeam.length,
    },
    mediaSummary,
    mediaAwaitingReview: mediaSummary.ORIGINAL + mediaSummary.REVIEW,
    mediaQueue,
    recentMedia,
    openIncidents,
    recentActivity,
    recentCompletions,
    completedWithoutArchive,
    counts: {
      services: await prisma.service.count({ where: { institutionId } }),
      equipment: equipmentSummary.total,
      media: mediaSummary.total,
      archives: await prisma.archiveRecord.count({ where: { institutionId } }),
      volunteers: activeVolunteers,
      upcomingServices: upcomingServices.length,
    },
  };
}

type ServiceForReadiness = {
  id: string;
  status: string;
  startsAt: Date;
  tasks: Array<{ status: string; dueAt: Date | null }>;
  assignments: Array<{ status: string }>;
  equipment: Array<{
    equipment: { id: string; name: string; assetTag: string; condition: string; custodyStatus: string };
  }>;
  media: Array<{ lifecycle: string }>;
};

export function buildReadiness(service: ServiceForReadiness, now = new Date()) {
  const completedTasks = service.tasks.filter((task) => task.status === "COMPLETED").length;
  const blockedTasks = service.tasks.filter((task) => task.status === "BLOCKED").length;
  const overdueTasks = service.tasks.filter(
    (task) => task.status !== "COMPLETED" && task.dueAt && task.dueAt < now,
  ).length;
  const confirmed = service.assignments.filter((assignment) => assignment.status === "CONFIRMED").length;
  const declined = service.assignments.filter((assignment) => assignment.status === "DECLINED").length;
  const unavailableEquipment = service.equipment.filter(
    ({ equipment }) =>
      equipment.condition === "NEEDS_REPAIR" ||
      equipment.condition === "RETIRED" ||
      equipment.custodyStatus === "CHECKED_OUT",
  );
  const approvedMedia = service.media.filter((asset) => ["APPROVED", "PUBLISHED"].includes(asset.lifecycle)).length;

  const components: ReadinessComponent[] = [
    {
      key: "schedule",
      label: "Service scheduled",
      done: 1,
      total: 1,
      state: "complete",
      href: `/services/${service.id}`,
      detail: "Date, time and venue are recorded.",
    },
    {
      key: "production",
      label: "Production plan",
      done: completedTasks,
      total: service.tasks.length,
      state:
        blockedTasks > 0
          ? "blocked"
          : service.tasks.length === 0
            ? "missing"
            : completedTasks === service.tasks.length
              ? "complete"
              : "partial",
      href: `/services/${service.id}`,
      detail:
        service.tasks.length === 0
          ? "No production tasks have been defined."
          : `${completedTasks} of ${service.tasks.length} tasks complete${overdueTasks > 0 ? `, ${overdueTasks} overdue` : ""}.`,
    },
    {
      key: "team",
      label: "Team assigned",
      done: confirmed,
      total: service.assignments.length,
      state:
        declined > 0
          ? "blocked"
          : service.assignments.length === 0
            ? "missing"
            : confirmed === service.assignments.length
              ? "complete"
              : "partial",
      href: `/services/${service.id}`,
      detail:
        service.assignments.length === 0
          ? "No volunteers are assigned."
          : `${confirmed} of ${service.assignments.length} assignment${service.assignments.length === 1 ? "" : "s"} confirmed${declined > 0 ? `, ${declined} declined` : ""}.`,
    },
    {
      key: "equipment",
      label: "Equipment allocated",
      done: service.equipment.length - unavailableEquipment.length,
      total: service.equipment.length,
      state:
        service.equipment.length === 0
          ? "missing"
          : unavailableEquipment.length > 0
            ? "blocked"
            : "complete",
      href: `/services/${service.id}`,
      detail:
        service.equipment.length === 0
          ? "No equipment has been allocated."
          : unavailableEquipment.length === 0
            ? `${service.equipment.length} item${service.equipment.length === 1 ? "" : "s"} allocated and available.`
            : `${unavailableEquipment.length} of ${service.equipment.length} item${service.equipment.length === 1 ? "" : "s"} ${unavailableEquipment.length === 1 ? "is" : "are"} not service-ready (needs repair, retired or checked out).`,
    },
    {
      key: "media",
      label: "Media reviewed",
      done: approvedMedia,
      total: service.media.length,
      state: service.media.length === 0 ? "missing" : approvedMedia === service.media.length ? "complete" : "partial",
      href: `/services/${service.id}`,
      detail:
        service.media.length === 0
          ? "No media is linked to this service."
          : `${approvedMedia} of ${service.media.length} linked assets are approved or published.`,
    },
  ];

  const scored = components.filter((component) => component.key !== "schedule" && component.total > 0);
  const score =
    scored.length === 0
      ? null
      : Math.round(
          (scored.reduce((sum, component) => sum + component.done / component.total, 0) / scored.length) * 100,
        );

  return {
    score,
    components,
    tasks: { total: service.tasks.length, completed: completedTasks, blocked: blockedTasks, overdue: overdueTasks },
    team: { total: service.assignments.length, confirmed, declined },
    equipment: {
      total: service.equipment.length,
      unavailable: unavailableEquipment.map(({ equipment }) => equipment),
    },
    media: { total: service.media.length, approved: approvedMedia },
  };
}

export type Overview = Awaited<ReturnType<typeof getOverview>>;
