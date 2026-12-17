import { Prisma, type CustodyStatus, type EquipmentCondition } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission, isManager } from "@/lib/auth/policy";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import {
  checkoutSchema,
  equipmentInputSchema,
  equipmentUpdateSchema,
  incidentResolveSchema,
  incidentSchema,
  maintenanceSchema,
  parseInput,
  returnSchema,
} from "@/lib/validation/schemas";
import { assertDepartmentExists, findEquipment, findService, resolveDepartmentForWrite } from "./guards";

export type EquipmentFilters = {
  q?: string;
  condition?: EquipmentCondition | "ALL";
  custody?: CustodyStatus | "ALL";
  departmentId?: string;
};

export async function listEquipment(ctx: AuthContext, filters: EquipmentFilters = {}) {
  const where: Prisma.EquipmentWhereInput = { institutionId: ctx.institution.id };
  if (filters.condition && filters.condition !== "ALL") where.condition = filters.condition;
  if (filters.custody && filters.custody !== "ALL") where.custodyStatus = filters.custody;
  if (filters.departmentId) where.departmentId = filters.departmentId;
  if (filters.q) {
    where.OR = [
      { name: { contains: filters.q, mode: "insensitive" } },
      { assetTag: { contains: filters.q, mode: "insensitive" } },
      { serialNumber: { contains: filters.q, mode: "insensitive" } },
      { brand: { contains: filters.q, mode: "insensitive" } },
    ];
  }

  return prisma.equipment.findMany({
    where,
    include: {
      department: true,
      custody: {
        where: { returnedAt: null },
        include: {
          checkedOutBy: { select: { displayName: true } },
          service: { select: { id: true, title: true } },
        },
        take: 1,
      },
      _count: { select: { maintenance: true, incidents: true } },
    },
    orderBy: [{ custodyStatus: "asc" }, { assetTag: "asc" }],
    take: 300,
  });
}

export async function listEquipmentOptions(ctx: AuthContext) {
  return prisma.equipment.findMany({
    where: { institutionId: ctx.institution.id },
    select: { id: true, name: true, assetTag: true, condition: true, custodyStatus: true },
    orderBy: { name: "asc" },
  });
}

export async function getEquipmentDetail(ctx: AuthContext, id: string) {
  const equipment = await prisma.equipment.findFirst({
    where: { id, institutionId: ctx.institution.id },
    include: {
      department: true,
      custody: {
        include: {
          checkedOutBy: { select: { displayName: true } },
          returnedTo: { select: { displayName: true } },
          service: { select: { id: true, title: true } },
        },
        orderBy: { checkedOutAt: "desc" },
      },
      maintenance: {
        include: { createdBy: { select: { displayName: true } } },
        orderBy: { createdAt: "desc" },
      },
      incidents: {
        include: { reportedBy: { select: { displayName: true } }, service: { select: { id: true, title: true } } },
        orderBy: { occurredAt: "desc" },
      },
      services: {
        include: { service: { select: { id: true, title: true, startsAt: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!equipment) return null;

  const activity = await prisma.activityEvent.findMany({
    where: { institutionId: ctx.institution.id, entityType: "equipment", entityId: equipment.id },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return { ...equipment, activity };
}

export async function createEquipment(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "equipment.create");
  const input = parseInput(equipmentInputSchema, raw);
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  try {
    return await prisma.$transaction(async (tx) => {
      const equipment = await tx.equipment.create({
        data: {
          institutionId: ctx.institution.id,
          assetTag: input.assetTag.toUpperCase(),
          name: input.name,
          category: input.category,
          brand: input.brand ?? null,
          model: input.model ?? null,
          serialNumber: input.serialNumber ?? null,
          acquiredAt: input.acquiredDate ? zonedInputToUtc(`${input.acquiredDate}T00:00`) : null,
          purchaseValue: input.purchaseValue !== undefined ? new Prisma.Decimal(input.purchaseValue) : null,
          condition: input.condition,
          departmentId,
          storageLocation: input.storageLocation ?? null,
          notes: input.notes ?? null,
          isDemo: ctx.institution.isDemo,
        },
      });
      await recordActivity(tx, ctx, {
        action: "equipment.registered",
        entityType: "equipment",
        entityId: equipment.id,
        summary: `Registered equipment “${equipment.name}” (${equipment.assetTag})`,
        metadata: { category: equipment.category, condition: equipment.condition },
      });
      return equipment;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("An equipment record with that identifier or serial number already exists.");
    }
    throw error;
  }
}

export async function updateEquipment(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "equipment.update");
  const input = parseInput(equipmentUpdateSchema, raw);
  const existing = await findEquipment(ctx, input.equipmentId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, existing.departmentId, {
    resourceLabel: "equipment",
  });

  if (existing.condition === "RETIRED" && input.condition !== "RETIRED" && !isManager(ctx.membership.role)) {
    throw new ForbiddenError("Only an administrator can return retired equipment to service.");
  }

  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId, existing.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  try {
    return await prisma.$transaction(async (tx) => {
      const equipment = await tx.equipment.update({
        where: { id: existing.id },
        data: {
          assetTag: input.assetTag.toUpperCase(),
          name: input.name,
          category: input.category,
          brand: input.brand ?? null,
          model: input.model ?? null,
          serialNumber: input.serialNumber ?? null,
          acquiredAt: input.acquiredDate ? zonedInputToUtc(`${input.acquiredDate}T00:00`) : null,
          purchaseValue: input.purchaseValue !== undefined ? new Prisma.Decimal(input.purchaseValue) : null,
          condition: input.condition,
          departmentId,
          storageLocation: input.storageLocation ?? null,
          notes: input.notes ?? null,
        },
      });
      await recordActivity(tx, ctx, {
        action: "equipment.updated",
        entityType: "equipment",
        entityId: equipment.id,
        summary: `Updated equipment “${equipment.name}”`,
        metadata: { condition: equipment.condition },
      });
      return equipment;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("An equipment record with that identifier or serial number already exists.");
    }
    throw error;
  }
}

export async function checkoutEquipment(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "equipment.checkout");
  const input = parseInput(checkoutSchema, raw);
  const equipment = await findEquipment(ctx, input.equipmentId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, equipment.departmentId, {
    resourceLabel: "equipment",
  });

  if (input.serviceId) await findService(ctx, input.serviceId);

  if (equipment.condition === "RETIRED") {
    throw new ConflictError("Retired equipment cannot be checked out.");
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const current = await tx.equipment.findFirst({
          where: { id: equipment.id, institutionId: ctx.institution.id },
        });
        if (!current) throw new NotFoundError("Equipment not found.");
        if (current.condition === "RETIRED") throw new ConflictError("Retired equipment cannot be checked out.");
        if (current.custodyStatus === "CHECKED_OUT") {
          throw new ConflictError("This equipment is already checked out.");
        }

        const openCustody = await tx.equipmentCustody.findFirst({
          where: { equipmentId: current.id, returnedAt: null },
          select: { id: true },
        });
        if (openCustody) throw new ConflictError("This equipment is already checked out.");

        const custody = await tx.equipmentCustody.create({
          data: {
            institutionId: ctx.institution.id,
            equipmentId: current.id,
            checkedOutById: ctx.user.id,
            holderName: input.holderName ?? ctx.user.displayName,
            holderContact: input.holderContact ?? null,
            serviceId: input.serviceId ?? null,
            dueAt: input.dueDate ? zonedInputToUtc(`${input.dueDate}T18:00`, ctx.institution.timezone) : null,
            conditionOut: input.conditionOut ?? current.condition,
            notes: input.notes ?? null,
          },
        });

        await tx.equipment.update({
          where: { id: current.id },
          data: { custodyStatus: "CHECKED_OUT" },
        });

        await recordActivity(tx, ctx, {
          action: "equipment.checked_out",
          entityType: "equipment",
          entityId: current.id,
          summary: `Checked out “${current.name}” to ${custody.holderName ?? ctx.user.displayName}`,
          metadata: { custodyId: custody.id, serviceId: input.serviceId ?? null },
        });

        return custody;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("This equipment was just checked out by someone else. Refresh and try again.");
    }
    throw error;
  }
}

export async function returnEquipment(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "equipment.return");
  const input = parseInput(returnSchema, raw);

  const custody = await prisma.equipmentCustody.findFirst({
    where: { id: input.custodyId, institutionId: ctx.institution.id },
    include: { equipment: true },
  });
  if (!custody) throw new NotFoundError("Checkout record not found.");
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, custody.equipment.departmentId, {
    resourceLabel: "equipment",
  });
  if (custody.returnedAt) throw new ConflictError("This equipment has already been returned.");

  return prisma.$transaction(async (tx) => {
    const returned = await tx.equipmentCustody.update({
      where: { id: custody.id },
      data: {
        returnedAt: new Date(),
        returnedToId: ctx.user.id,
        conditionIn: input.conditionIn,
        notes: input.notes ? `${custody.notes ? custody.notes + "\n" : ""}${input.notes}` : custody.notes,
      },
    });

    await tx.equipment.update({
      where: { id: custody.equipmentId },
      data: {
        custodyStatus: "AVAILABLE",
        condition: input.conditionIn,
      },
    });

    await recordActivity(tx, ctx, {
      action: "equipment.returned",
      entityType: "equipment",
      entityId: custody.equipmentId,
      summary: `Returned “${custody.equipment.name}” in ${input.conditionIn.replaceAll("_", " ").toLowerCase()} condition`,
      metadata: { custodyId: custody.id },
    });

    return returned;
  });
}

export async function addMaintenance(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "equipment.maintain");
  const input = parseInput(maintenanceSchema, raw);
  const equipment = await findEquipment(ctx, input.equipmentId);
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, equipment.departmentId, {
    resourceLabel: "equipment",
  });

  return prisma.$transaction(async (tx) => {
    const record = await tx.maintenanceRecord.create({
      data: {
        institutionId: ctx.institution.id,
        equipmentId: equipment.id,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        performedAt: input.performedDate ? zonedInputToUtc(`${input.performedDate}T12:00`) : null,
        performedBy: input.performedBy ?? null,
        cost: input.cost !== undefined ? new Prisma.Decimal(input.cost) : null,
        createdById: ctx.user.id,
      },
    });
    await recordActivity(tx, ctx, {
      action: "equipment.maintenance_recorded",
      entityType: "equipment",
      entityId: equipment.id,
      summary: `Recorded maintenance for “${equipment.name}”: ${record.title}`,
      metadata: { maintenanceId: record.id, status: record.status },
    });
    return record;
  });
}

export async function reportIncident(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "incident.create");
  const input = parseInput(incidentSchema, raw);

  const equipment = input.equipmentId ? await findEquipment(ctx, input.equipmentId) : null;
  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  if (!equipment && !service) {
    throw new ConflictError("Link the incident to equipment or a service.");
  }

  if (ctx.membership.role === "DEPARTMENT_LEAD") {
    assertDepartmentScope(
      ctx.membership.role,
      ctx.membership.departmentId,
      equipment?.departmentId ?? service?.departmentId ?? null,
      { resourceLabel: "incidents" },
    );
  }

  return prisma.$transaction(async (tx) => {
    const incident = await tx.incident.create({
      data: {
        institutionId: ctx.institution.id,
        equipmentId: equipment?.id ?? null,
        serviceId: service?.id ?? null,
        title: input.title,
        description: input.description,
        severity: input.severity,
        occurredAt: input.occurredAt ? zonedInputToUtc(input.occurredAt, ctx.institution.timezone) : new Date(),
        reportedById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "incident.reported",
      entityType: "incident",
      entityId: incident.id,
      summary: `Reported incident “${incident.title}”`,
      metadata: {
        severity: incident.severity,
        equipmentId: equipment?.id ?? null,
        serviceId: service?.id ?? null,
      },
    });
    if (equipment && (input.severity === "HIGH" || input.severity === "CRITICAL")) {
      await tx.equipment.update({
        where: { id: equipment.id },
        data: { condition: equipment.condition === "RETIRED" ? "RETIRED" : "NEEDS_REPAIR" },
      });
    }
    return incident;
  });
}

export async function resolveIncident(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "incident.resolve");
  const input = parseInput(incidentResolveSchema, raw);

  const incident = await prisma.incident.findFirst({
    where: { id: input.incidentId, institutionId: ctx.institution.id },
    include: { equipment: true, service: true },
  });
  if (!incident) throw new NotFoundError("Incident not found.");
  assertDepartmentScope(
    ctx.membership.role,
    ctx.membership.departmentId,
    incident.equipment?.departmentId ?? incident.service?.departmentId ?? null,
    { resourceLabel: "incidents" },
  );

  return prisma.$transaction(async (tx) => {
    const updated = await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: input.status,
        resolutionNotes: input.resolutionNotes ?? incident.resolutionNotes,
        resolvedAt: input.status === "RESOLVED" ? new Date() : null,
      },
    });
    await recordActivity(tx, ctx, {
      action: input.status === "RESOLVED" ? "incident.resolved" : "incident.updated",
      entityType: "incident",
      entityId: incident.id,
      summary:
        input.status === "RESOLVED"
          ? `Resolved incident “${incident.title}”`
          : `Updated incident “${incident.title}” to ${input.status.toLowerCase()}`,
      metadata: { status: input.status },
    });
    return updated;
  });
}

export async function listOpenIncidents(ctx: AuthContext, take = 20) {
  return prisma.incident.findMany({
    where: { institutionId: ctx.institution.id, status: { not: "RESOLVED" } },
    include: {
      equipment: { select: { id: true, name: true, assetTag: true } },
      service: { select: { id: true, title: true } },
      reportedBy: { select: { displayName: true } },
    },
    orderBy: [{ severity: "desc" }, { occurredAt: "desc" }],
    take,
  });
}
