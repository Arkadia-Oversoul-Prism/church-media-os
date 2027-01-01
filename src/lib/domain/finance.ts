import { Prisma, type BudgetState, type CostCategory, type CostProvenance } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertDepartmentScope, assertPermission, isManager } from "@/lib/auth/policy";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { zonedInputToUtc } from "@/lib/format";
import {
  budgetLineSchema,
  budgetSchema,
  budgetStateSchema,
  costEntrySchema,
  costVoidSchema,
  parseInput,
} from "@/lib/validation/schemas";
import { assertDepartmentExists, findEditorialEntry, findService, findTask, resolveDepartmentForWrite, todayInZone } from "./guards";
import { parseAmountToMinor, sumMinor } from "./money";

export type BudgetFilters = {
  state?: BudgetState | "ALL";
  departmentId?: string;
};

export type BudgetRow = {
  id: string;
  name: string;
  state: BudgetState;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  department: { id: string; name: string } | null;
  lineCount: number;
  plannedMinor: number;
  actualMinor: number;
  estimatedMinor: number;
  varianceMinor: number | null;
  overBudget: boolean;
  voidedCount: number;
};

export type BudgetLineRow = {
  id: string;
  category: CostCategory;
  description: string;
  plannedMinor: number;
  actualMinor: number;
  estimatedMinor: number;
  varianceMinor: number;
  overBudget: boolean;
  entryCount: number;
  voidedCount: number;
};

export type BudgetSummary = {
  budget: {
    id: string;
    name: string;
    state: BudgetState;
    currency: string;
    periodStart: Date;
    periodEnd: Date;
    notes: string | null;
    activatedAt: Date | null;
    closedAt: Date | null;
    department: { id: string; name: string } | null;
    createdBy: string;
    createdAt: Date;
  };
  lines: BudgetLineRow[];
  plannedMinor: number;
  actualMinor: number;
  estimatedMinor: number;
  /** null when the budget has no lines: nothing was planned, which is not a plan of zero. */
  varianceMinor: number | null;
  overBudget: boolean;
  voidedCount: number;
  voidedMinor: number;
  unbudgetedMinor: number;
  unbudgetedCount: number;
  unbudgetedWindow: "DEPARTMENT" | "INSTITUTION";
  mixedCurrencies: string[];
  entries: Array<{
    id: string;
    amountMinor: number;
    currency: string;
    category: CostCategory;
    provenance: CostProvenance;
    state: "RECORDED" | "VOIDED";
    incurredOn: Date;
    vendor: string | null;
    reference: string | null;
    note: string | null;
    voidReason: string | null;
    budgetLineId: string | null;
    lineDescription: string | null;
    recordedBy: string;
    service: { id: string; title: string } | null;
  }>;
};

/** Provenance values that describe money that was actually spent. */
const ACTUAL_PROVENANCE: CostProvenance[] = ["PRIMARY", "RECONSTRUCTED"];

const BUDGET_INCLUDE = {
  department: { select: { id: true, name: true } },
  createdBy: { select: { displayName: true } },
  lines: { select: { id: true, category: true, description: true, plannedMinor: true } },
} satisfies Prisma.BudgetInclude;

function isActual(entry: { provenance: CostProvenance; state: "RECORDED" | "VOIDED" }): boolean {
  return entry.state === "RECORDED" && ACTUAL_PROVENANCE.includes(entry.provenance);
}

function isEstimate(entry: { provenance: CostProvenance; state: "RECORDED" | "VOIDED" }): boolean {
  return entry.state === "RECORDED" && entry.provenance === "ESTIMATE";
}

function budgetScope(ctx: AuthContext, filters: BudgetFilters): Prisma.BudgetWhereInput | null {
  if (ctx.membership.role === "DEPARTMENT_LEAD" && !ctx.membership.departmentId) return null;
  const where: Prisma.BudgetWhereInput = { institutionId: ctx.institution.id };
  if (filters.state && filters.state !== "ALL") where.state = filters.state;
  if (filters.departmentId) where.departmentId = filters.departmentId;
  if (!isManager(ctx.membership.role)) where.departmentId = ctx.membership.departmentId;
  return where;
}

/** A department lead reads only their own department; a manager reads the institution. */
export async function listBudgets(ctx: AuthContext, filters: BudgetFilters = {}): Promise<BudgetRow[]> {
  assertPermission(ctx.membership.role, "finance.read");
  const where = budgetScope(ctx, filters);
  if (!where) return [];

  const budgets = await prisma.budget.findMany({
    where,
    include: BUDGET_INCLUDE,
    orderBy: [{ periodStart: "desc" }, { name: "asc" }],
    take: 100,
  });
  if (budgets.length === 0) return [];

  const lineIds = budgets.flatMap((budget) => budget.lines.map((line) => line.id));
  const entries = lineIds.length
    ? await prisma.costEntry.findMany({
        where: { institutionId: ctx.institution.id, budgetLineId: { in: lineIds } },
        select: { budgetLineId: true, amountMinor: true, provenance: true, state: true },
      })
    : [];

  const lineToBudget = new Map<string, string>();
  for (const budget of budgets) for (const line of budget.lines) lineToBudget.set(line.id, budget.id);

  return budgets.map((budget) => {
    const planned = sumMinor(budget.lines.map((line) => line.plannedMinor));
    const own = entries.filter((entry) => lineToBudget.get(entry.budgetLineId ?? "") === budget.id);
    const actual = sumMinor(own.filter(isActual).map((entry) => entry.amountMinor));
    const estimated = sumMinor(own.filter(isEstimate).map((entry) => entry.amountMinor));
    const variance = budget.lines.length === 0 ? null : Number(planned - actual);
    return {
      id: budget.id,
      name: budget.name,
      state: budget.state,
      currency: budget.currency,
      periodStart: budget.periodStart,
      periodEnd: budget.periodEnd,
      department: budget.department,
      lineCount: budget.lines.length,
      plannedMinor: Number(planned),
      actualMinor: Number(actual),
      estimatedMinor: Number(estimated),
      varianceMinor: variance,
      overBudget: variance !== null && variance < 0,
      voidedCount: own.filter((entry) => entry.state === "VOIDED").length,
    };
  });
}

async function loadBudget(ctx: AuthContext, budgetId: string) {
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, institutionId: ctx.institution.id },
    include: { ...BUDGET_INCLUDE, lines: { include: { createdBy: { select: { displayName: true } } } } },
  });
  if (!budget) throw new NotFoundError("Budget not found in this institution.");
  assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, budget.departmentId, {
    resourceLabel: "budgets",
  });
  return budget;
}

export async function getBudgetSummary(ctx: AuthContext, budgetId: string): Promise<BudgetSummary> {
  assertPermission(ctx.membership.role, "finance.read");
  const budget = await loadBudget(ctx, budgetId);

  const lineIds = budget.lines.map((line) => line.id);
  const [entries, unbudgeted] = await Promise.all([
    prisma.costEntry.findMany({
      where: { institutionId: ctx.institution.id, budgetLineId: { in: lineIds } },
      include: {
        recordedBy: { select: { displayName: true } },
        service: { select: { id: true, title: true } },
      },
      orderBy: [{ incurredOn: "desc" }, { createdAt: "desc" }],
      take: 500,
    }),
    prisma.costEntry.findMany({
      where: {
        institutionId: ctx.institution.id,
        budgetLineId: null,
        state: "RECORDED",
        incurredOn: { gte: budget.periodStart, lte: budget.periodEnd },
        ...(budget.departmentId ? { departmentId: budget.departmentId } : {}),
      },
      select: { amountMinor: true },
    }),
  ]);

  // Entries in another currency are never added to this budget's totals; they are
  // reported as a defect instead, because one blended figure would be wrong.
  const inCurrency = entries.filter((entry) => entry.currency === budget.currency);
  const foreignCurrencies = [...new Set(entries.map((entry) => entry.currency))].filter(
    (code) => code !== budget.currency,
  );

  const lineDescription = new Map(budget.lines.map((line) => [line.id, line.description]));
  const lines: BudgetLineRow[] = budget.lines.map((line) => {
    const own = inCurrency.filter((entry) => entry.budgetLineId === line.id);
    const actual = sumMinor(own.filter(isActual).map((entry) => entry.amountMinor));
    const estimated = sumMinor(own.filter(isEstimate).map((entry) => entry.amountMinor));
    return {
      id: line.id,
      category: line.category,
      description: line.description,
      plannedMinor: Number(line.plannedMinor),
      actualMinor: Number(actual),
      estimatedMinor: Number(estimated),
      varianceMinor: Number(line.plannedMinor - actual),
      overBudget: line.plannedMinor - actual < BigInt(0),
      entryCount: own.filter((entry) => entry.state === "RECORDED").length,
      voidedCount: own.filter((entry) => entry.state === "VOIDED").length,
    };
  });

  const plannedMinor = Number(sumMinor(budget.lines.map((line) => line.plannedMinor)));
  const actualMinor = Number(sumMinor(inCurrency.filter(isActual).map((entry) => entry.amountMinor)));
  const estimatedMinor = Number(sumMinor(inCurrency.filter(isEstimate).map((entry) => entry.amountMinor)));
  const varianceMinor = budget.lines.length === 0 ? null : plannedMinor - actualMinor;
  const voided = inCurrency.filter((entry) => entry.state === "VOIDED");

  return {
    budget: {
      id: budget.id,
      name: budget.name,
      state: budget.state,
      currency: budget.currency,
      periodStart: budget.periodStart,
      periodEnd: budget.periodEnd,
      notes: budget.notes,
      activatedAt: budget.activatedAt,
      closedAt: budget.closedAt,
      department: budget.department,
      createdBy: budget.createdBy.displayName,
      createdAt: budget.createdAt,
    },
    lines,
    plannedMinor,
    actualMinor,
    estimatedMinor,
    varianceMinor,
    overBudget: varianceMinor !== null && varianceMinor < 0,
    voidedCount: voided.length,
    voidedMinor: Number(sumMinor(voided.map((entry) => entry.amountMinor))),
    unbudgetedMinor: Number(sumMinor(unbudgeted.map((entry) => entry.amountMinor))),
    unbudgetedCount: unbudgeted.length,
    unbudgetedWindow: budget.departmentId ? "DEPARTMENT" : "INSTITUTION",
    mixedCurrencies: foreignCurrencies.sort(),
    entries: entries.map((entry) => ({
      id: entry.id,
      amountMinor: Number(entry.amountMinor),
      currency: entry.currency,
      category: entry.category,
      provenance: entry.provenance,
      state: entry.state,
      incurredOn: entry.incurredOn,
      vendor: entry.vendor,
      reference: entry.reference,
      note: entry.note,
      voidReason: entry.voidReason,
      budgetLineId: entry.budgetLineId,
      lineDescription: entry.budgetLineId ? lineDescription.get(entry.budgetLineId) ?? null : null,
      recordedBy: entry.recordedBy.displayName,
      service: entry.service,
    })),
  };
}

/** Costs recorded with no budget line, reported apart from every budget total. */
export async function listUnbudgetedCosts(ctx: AuthContext, options: { from?: Date; to?: Date; limit?: number } = {}) {
  assertPermission(ctx.membership.role, "finance.read");
  const where: Prisma.CostEntryWhereInput = {
    institutionId: ctx.institution.id,
    budgetLineId: null,
    state: "RECORDED",
  };
  if (!isManager(ctx.membership.role)) where.departmentId = ctx.membership.departmentId;
  if (options.from || options.to) {
    where.incurredOn = {
      ...(options.from ? { gte: options.from } : {}),
      ...(options.to ? { lte: options.to } : {}),
    };
  }
  return prisma.costEntry.findMany({
    where,
    include: {
      recordedBy: { select: { displayName: true } },
      department: { select: { id: true, name: true } },
    },
    orderBy: [{ incurredOn: "desc" }],
    take: options.limit ?? 50,
  });
}

export async function createBudget(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "finance.manage");
  const input = parseInput(budgetSchema, raw);
  const periodStart = zonedInputToUtc(`${input.periodStart}T00:00`, ctx.institution.timezone);
  const periodEnd = zonedInputToUtc(`${input.periodEnd}T23:59`, ctx.institution.timezone);
  if (periodEnd.getTime() < periodStart.getTime()) {
    throw new ConflictError("The budget period must end on or after the day it starts.");
  }
  const departmentId = resolveDepartmentForWrite(ctx, input.departmentId);
  if (departmentId) await assertDepartmentExists(ctx, departmentId);

  return prisma.$transaction(async (tx) => {
    let budget;
    try {
      budget = await tx.budget.create({
        data: {
          institutionId: ctx.institution.id,
          departmentId,
          name: input.name,
          state: "DRAFT",
          currency: ctx.institution.currency,
          periodStart,
          periodEnd,
          notes: input.notes ?? null,
          createdById: ctx.user.id,
          isDemo: ctx.institution.isDemo,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictError("A budget with that name already starts on that day.");
      }
      throw error;
    }
    await recordActivity(tx, ctx, {
      action: "finance.budget_created",
      entityType: "budget",
      entityId: budget.id,
      summary: `Created the ${budget.currency} budget “${budget.name}”`,
      metadata: {
        departmentId,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
      },
    });
    return budget;
  });
}

const TRANSITIONS: Record<"ACTIVE" | "CLOSED", BudgetState[]> = {
  ACTIVE: ["DRAFT"],
  CLOSED: ["DRAFT", "ACTIVE"],
};

export async function changeBudgetState(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "finance.manage");
  const input = parseInput(budgetStateSchema, raw);
  if (input.state === "DRAFT") {
    throw new ConflictError("A budget cannot be returned to draft.");
  }
  const budget = await loadBudget(ctx, input.budgetId);
  if (!TRANSITIONS[input.state].includes(budget.state)) {
    throw new ConflictError(`A ${budget.state.toLowerCase()} budget cannot move to ${input.state.toLowerCase()}.`);
  }
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.budget.update({
      where: { id: budget.id },
      data: {
        state: input.state,
        ...(input.state === "ACTIVE" ? { activatedAt: now } : { closedAt: now }),
      },
    });
    await recordActivity(tx, ctx, {
      action: input.state === "ACTIVE" ? "finance.budget_activated" : "finance.budget_closed",
      entityType: "budget",
      entityId: updated.id,
      summary: `${input.state === "ACTIVE" ? "Activated" : "Closed"} the budget “${updated.name}”`,
      metadata: { from: budget.state, to: updated.state },
    });
    return updated;
  });
}

export async function addBudgetLine(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "finance.manage");
  const input = parseInput(budgetLineSchema, raw);
  const budget = await loadBudget(ctx, input.budgetId);
  if (budget.state === "CLOSED") {
    throw new ConflictError("A closed budget cannot take a new line.");
  }
  const plannedMinor = parseAmountToMinor(input.plannedAmount, "Planned amount");

  return prisma.$transaction(async (tx) => {
    const line = await tx.budgetLine.create({
      data: {
        budgetId: budget.id,
        category: input.category,
        description: input.description,
        plannedMinor,
        notes: input.notes ?? null,
        createdById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "finance.line_added",
      entityType: "budget",
      entityId: budget.id,
      summary: `Planned ${input.description} in the budget “${budget.name}”`,
      metadata: { lineId: line.id, category: line.category, plannedMinor: plannedMinor.toString() },
    });
    return line;
  });
}

export async function recordCostEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "finance.manage");
  const input = parseInput(costEntrySchema, raw);
  const amountMinor = parseAmountToMinor(input.amount, "Amount");
  const incurredOn = zonedInputToUtc(`${input.incurredOn}T00:00`, ctx.institution.timezone);
  if (incurredOn.getTime() > Date.now()) {
    throw new ConflictError("A cost cannot be incurred in the future; record it once it happens.");
  }

  let category: CostCategory;
  let currency = ctx.institution.currency;
  let departmentId: string | null;
  let budgetId: string | null = null;

  if (input.budgetLineId) {
    const line = await prisma.budgetLine.findFirst({
      where: { id: input.budgetLineId, budget: { institutionId: ctx.institution.id } },
      include: { budget: { select: { id: true, state: true, currency: true, departmentId: true } } },
    });
    if (!line) throw new NotFoundError("Budget line not found in this institution.");
    assertDepartmentScope(ctx.membership.role, ctx.membership.departmentId, line.budget.departmentId, {
      resourceLabel: "budget lines",
    });
    if (line.budget.state !== "ACTIVE") {
      throw new ConflictError(
        `“${line.description}” belongs to a ${line.budget.state.toLowerCase()} budget, so a cost cannot be recorded against it.`,
      );
    }
    category = line.category;
    currency = line.budget.currency;
    departmentId = line.budget.departmentId;
    budgetId = line.budget.id;
  } else {
    if (!input.category) throw new ConflictError("Choose a budget line or a category.");
    category = input.category;
    departmentId = resolveDepartmentForWrite(ctx, input.departmentId);
    if (departmentId) await assertDepartmentExists(ctx, departmentId);
  }

  const service = input.serviceId ? await findService(ctx, input.serviceId) : null;
  const task = input.productionTaskId ? await findTask(ctx, input.productionTaskId) : null;
  const editorial = input.editorialEntryId ? await findEditorialEntry(ctx, input.editorialEntryId) : null;

  return prisma.$transaction(async (tx) => {
    const entry = await tx.costEntry.create({
      data: {
        institutionId: ctx.institution.id,
        budgetLineId: input.budgetLineId ?? null,
        departmentId: departmentId ?? service?.departmentId ?? task?.departmentId ?? null,
        serviceId: service?.id ?? null,
        productionTaskId: task?.id ?? null,
        editorialEntryId: editorial?.id ?? null,
        category,
        amountMinor,
        currency,
        incurredOn,
        provenance: input.provenance,
        vendor: input.vendor ?? null,
        reference: input.reference ?? null,
        note: input.note ?? null,
        recordedById: ctx.user.id,
        isDemo: ctx.institution.isDemo,
      },
    });
    await recordActivity(tx, ctx, {
      action: "finance.cost_recorded",
      entityType: "cost_entry",
      entityId: entry.id,
      summary: `Recorded ${entry.currency} ${(Number(amountMinor) / 100).toFixed(2)} of ${category.toLowerCase().replaceAll("_", " ")} cost`,
      metadata: {
        budgetId,
        budgetLineId: entry.budgetLineId,
        provenance: entry.provenance,
        amountMinor: amountMinor.toString(),
        incurredOn: incurredOn.toISOString(),
      },
    });
    return entry;
  });
}

export async function voidCostEntry(ctx: AuthContext, raw: Record<string, unknown>) {
  assertPermission(ctx.membership.role, "finance.manage");
  const input = parseInput(costVoidSchema, raw);
  const entry = await prisma.costEntry.findFirst({
    where: { id: input.entryId, institutionId: ctx.institution.id },
    include: { budgetLine: { select: { budget: { select: { departmentId: true } } } } },
  });
  if (!entry) throw new NotFoundError("Cost entry not found in this institution.");
  assertDepartmentScope(
    ctx.membership.role,
    ctx.membership.departmentId,
    entry.departmentId ?? entry.budgetLine?.budget.departmentId ?? null,
    { resourceLabel: "cost entries" },
  );
  if (entry.state === "VOIDED") {
    throw new ConflictError("That cost entry is already voided.");
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.costEntry.update({
      where: { id: entry.id },
      data: { state: "VOIDED", voidedAt: now, voidReason: input.reason },
    });
    await recordActivity(tx, ctx, {
      action: "finance.cost_voided",
      entityType: "cost_entry",
      entityId: updated.id,
      summary: `Voided a ${entry.currency} ${(Number(entry.amountMinor) / 100).toFixed(2)} cost entry`,
      metadata: {
        amountMinor: entry.amountMinor.toString(),
        provenance: entry.provenance,
        reason: input.reason,
      },
    });
    return updated;
  });
}

/**
 * The finance surface reports four numbers, never one: what was planned, what
 * was actually spent, what is only estimated, and what was spent with no line
 * at all. An estimate that was folded into "spend" would be a forecast
 * presented as fact, which is the failure this split exists to prevent.
 */
export async function getFinanceOverview(ctx: AuthContext) {
  assertPermission(ctx.membership.role, "finance.read");
  const budgets = await listBudgets(ctx, { state: "ALL" });
  const unbudgeted = await listUnbudgetedCosts(ctx, { limit: 200 });
  const active = budgets.filter((budget) => budget.state === "ACTIVE");
  return {
    budgets,
    activeCount: active.length,
    plannedMinor: active.reduce((total, budget) => total + budget.plannedMinor, 0),
    actualMinor: active.reduce((total, budget) => total + budget.actualMinor, 0),
    estimatedMinor: active.reduce((total, budget) => total + budget.estimatedMinor, 0),
    overBudgetCount: active.filter((budget) => budget.overBudget).length,
    unbudgeted,
    unbudgetedMinor: unbudgeted.reduce((total, entry) => total + Number(entry.amountMinor), 0),
  };
}

export { todayInZone };
