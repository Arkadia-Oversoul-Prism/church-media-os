import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  addBudgetLine,
  changeBudgetState,
  createBudget,
  getBudgetSummary,
  getFinanceOverview,
  listBudgets,
  listUnbudgetedCosts,
  recordCostEntry,
  voidCostEntry,
} from "@/lib/domain/finance";
import { addDays, dayKeyInZone } from "@/lib/domain/editorial-window";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const TZ = "Africa/Lagos";

let fixture: Fixture;
let today: string;

function draftBudget(overrides: Record<string, unknown> = {}) {
  return createBudget(fixture.ctx.OWNER, {
    name: "Production budget",
    periodStart: "2020-01-01",
    periodEnd: today,
    ...overrides,
  });
}

async function activeBudget(overrides: Record<string, unknown> = {}) {
  const budget = await draftBudget(overrides);
  await changeBudgetState(fixture.ctx.OWNER, { budgetId: budget.id, state: "ACTIVE" });
  return budget;
}

function planLine(budgetId: string, plannedAmount = "25000.00", overrides: Record<string, unknown> = {}) {
  return addBudgetLine(fixture.ctx.OWNER, {
    budgetId,
    category: "PRODUCTION",
    description: "Camera hire",
    plannedAmount,
    ...overrides,
  });
}

function record(overrides: Record<string, unknown> = {}) {
  return recordCostEntry(fixture.ctx.OWNER, {
    amount: "1250.00",
    incurredOn: today,
    provenance: "PRIMARY",
    ...overrides,
  });
}

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
  today = dayKeyInZone(new Date(), TZ);
});

describe("operational finance", () => {
  it("creates a draft budget in the institution currency and audits it", async () => {
    const budget = await draftBudget();

    expect(budget.state).toBe("DRAFT");
    expect(budget.currency).toBe("NGN");
    expect(budget.departmentId).toBeNull();
    expect(budget.institutionId).toBe(fixture.institutionId);
    expect(await activityCount(fixture.institutionId, "finance.budget_created")).toBe(1);
  });

  it("refuses budget creation to a volunteer and writes no activity", async () => {
    const before = await activityCount(fixture.institutionId);
    await expect(
      createBudget(fixture.ctx.VOLUNTEER, {
        name: "Volunteer budget",
        periodStart: "2020-01-01",
        periodEnd: today,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await activityCount(fixture.institutionId)).toBe(before);
  });

  it("confines a department lead to their own department", async () => {
    await expect(
      createBudget(fixture.ctx.DEPARTMENT_LEAD, {
        name: "Sound budget",
        periodStart: "2020-01-01",
        periodEnd: today,
        departmentId: fixture.departments.sound,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const own = await createBudget(fixture.ctx.DEPARTMENT_LEAD, {
      name: "Media budget",
      periodStart: "2020-01-01",
      periodEnd: today,
    });
    expect(own.departmentId).toBe(fixture.departments.media);
  });

  it("refuses a period that ends before it starts", async () => {
    await expect(
      createBudget(fixture.ctx.OWNER, {
        name: "Backwards budget",
        periodStart: today,
        periodEnd: "2020-01-01",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("plans a line on a draft budget and refuses one on a closed budget", async () => {
    const budget = await draftBudget();
    const line = await planLine(budget.id);
    expect(Number(line.plannedMinor)).toBe(2_500_000);

    await changeBudgetState(fixture.ctx.OWNER, { budgetId: budget.id, state: "CLOSED" });
    await expect(planLine(budget.id, "100.00")).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a zero or over-precise planned amount", async () => {
    const budget = await draftBudget();
    await expect(planLine(budget.id, "0")).rejects.toBeInstanceOf(AppError);
    await expect(planLine(budget.id, "10.005")).rejects.toBeInstanceOf(AppError);
    expect(await prisma.budgetLine.count({ where: { budgetId: budget.id } })).toBe(0);
  });

  it("records a cost against an active line, inheriting its category and currency", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);

    const entry = await record({ budgetLineId: line.id });

    expect(entry.category).toBe("PRODUCTION");
    expect(entry.currency).toBe("NGN");
    expect(entry.state).toBe("RECORDED");
    expect(Number(entry.amountMinor)).toBe(125_000);
    expect(await activityCount(fixture.institutionId, "finance.cost_recorded")).toBe(1);
  });

  it("refuses a cost against a draft budget's line", async () => {
    const budget = await draftBudget();
    const line = await planLine(budget.id);

    await expect(record({ budgetLineId: line.id })).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.costEntry.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });

  it("reports an estimate separately and never as actual spend", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);
    await record({ budgetLineId: line.id, amount: "1250.00", provenance: "PRIMARY" });
    await record({ budgetLineId: line.id, amount: "3000.00", provenance: "ESTIMATE" });

    const summary = await getBudgetSummary(fixture.ctx.OWNER, budget.id);

    expect(summary.plannedMinor).toBe(2_500_000);
    expect(summary.actualMinor).toBe(125_000);
    expect(summary.estimatedMinor).toBe(300_000);
    expect(summary.varianceMinor).toBe(2_375_000);
    expect(summary.overBudget).toBe(false);
  });

  it("voids an entry with a reason, keeps it readable, and excludes it from actuals", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);
    const entry = await record({ budgetLineId: line.id });

    await voidCostEntry(fixture.ctx.OWNER, {
      entryId: entry.id,
      reason: "Duplicate of a cost already recorded in January.",
    });

    const summary = await getBudgetSummary(fixture.ctx.OWNER, budget.id);
    expect(summary.actualMinor).toBe(0);
    expect(summary.voidedCount).toBe(1);
    expect(summary.voidedMinor).toBe(125_000);
    expect(summary.entries[0].state).toBe("VOIDED");
    expect(summary.entries[0].voidReason).toContain("Duplicate");

    const persisted = await prisma.costEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(persisted.state).toBe("VOIDED");
    expect(Number(persisted.amountMinor)).toBe(125_000);

    await expect(
      voidCostEntry(fixture.ctx.OWNER, { entryId: entry.id, reason: "Trying to void it a second time." }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a void whose reason is too short to be an audit record", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);
    const entry = await record({ budgetLineId: line.id });

    await expect(
      voidCostEntry(fixture.ctx.OWNER, { entryId: entry.id, reason: "typo" }),
    ).rejects.toBeInstanceOf(AppError);

    const persisted = await prisma.costEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(persisted.state).toBe("RECORDED");
  });

  it("refuses a cost incurred in the future", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);

    await expect(
      record({ budgetLineId: line.id, incurredOn: addDays(today, 1) }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("records an unbudgeted cost apart from every budget total", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);
    await record({ budgetLineId: line.id, amount: "1000.00" });
    await record({ category: "TRAVEL", amount: "400.00" });

    const summary = await getBudgetSummary(fixture.ctx.OWNER, budget.id);

    expect(summary.actualMinor).toBe(100_000);
    expect(summary.unbudgetedMinor).toBe(40_000);
    expect(summary.unbudgetedCount).toBe(1);
    expect(summary.unbudgetedWindow).toBe("INSTITUTION");

    const unbudgeted = await listUnbudgetedCosts(fixture.ctx.OWNER);
    expect(unbudgeted).toHaveLength(1);
    expect(unbudgeted[0].category).toBe("TRAVEL");
  });

  it("requires a named source for a reconstructed cost", async () => {
    await activeBudget();
    await expect(record({ category: "OTHER", provenance: "RECONSTRUCTED" })).rejects.toBeInstanceOf(AppError);

    const entry = await record({
      category: "OTHER",
      provenance: "RECONSTRUCTED",
      reference: "2026 paper receipts book, page 12",
    });
    expect(entry.reference).toBe("2026 paper receipts book, page 12");
  });

  it("conceals another institution's budget", async () => {
    const suffix = Math.random().toString(36).slice(2, 8);
    const foreign = await prisma.institution.create({
      data: { slug: `test-foreign-${suffix}`, name: "Other Chapel", location: "Elsewhere" },
    });
    const foreignUser = await prisma.user.create({
      data: {
        firebaseUid: `test:foreign:${suffix}`,
        email: `foreign-${suffix}@example.test`,
        displayName: "Foreign Owner",
      },
    });
    const foreignBudget = await prisma.budget.create({
      data: {
        institutionId: foreign.id,
        name: "Foreign budget",
        currency: "NGN",
        periodStart: new Date("2020-01-01T00:00:00.000Z"),
        periodEnd: new Date(),
        createdById: foreignUser.id,
      },
    });

    await expect(getBudgetSummary(fixture.ctx.OWNER, foreignBudget.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses every finance read to a volunteer and a viewer", async () => {
    const budget = await draftBudget();
    for (const role of ["VOLUNTEER", "VIEWER"] as const) {
      await expect(listBudgets(fixture.ctx[role])).rejects.toBeInstanceOf(ForbiddenError);
      await expect(getFinanceOverview(fixture.ctx[role])).rejects.toBeInstanceOf(ForbiddenError);
      await expect(getBudgetSummary(fixture.ctx[role], budget.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("reports no plan rather than zero when a budget has no lines", async () => {
    const budget = await activeBudget();
    const summary = await getBudgetSummary(fixture.ctx.OWNER, budget.id);

    expect(summary.lines).toHaveLength(0);
    expect(summary.plannedMinor).toBe(0);
    expect(summary.varianceMinor).toBeNull();
    expect(summary.overBudget).toBe(false);
  });

  it("flags an entry in another currency instead of summing it", async () => {
    const budget = await activeBudget();
    const line = await planLine(budget.id);
    await record({ budgetLineId: line.id, amount: "1000.00" });
    await prisma.costEntry.create({
      data: {
        institutionId: fixture.institutionId,
        budgetLineId: line.id,
        category: "PRODUCTION",
        amountMinor: BigInt(50_000),
        currency: "USD",
        incurredOn: new Date(`${today}T00:00:00.000Z`),
        provenance: "PRIMARY",
        recordedById: fixture.ctx.OWNER.user.id,
      },
    });

    const summary = await getBudgetSummary(fixture.ctx.OWNER, budget.id);

    expect(summary.mixedCurrencies).toEqual(["USD"]);
    expect(summary.actualMinor).toBe(100_000);
  });

  it("lets a department lead read only their own department's budgets", async () => {
    await createBudget(fixture.ctx.OWNER, {
      name: "Sound budget",
      periodStart: "2020-01-01",
      periodEnd: today,
      departmentId: fixture.departments.sound,
    });
    await createBudget(fixture.ctx.OWNER, {
      name: "Media budget",
      periodStart: "2020-01-01",
      periodEnd: today,
      departmentId: fixture.departments.media,
    });
    await createBudget(fixture.ctx.OWNER, {
      name: "Institution budget",
      periodStart: "2020-01-01",
      periodEnd: today,
    });

    const leadView = await listBudgets(fixture.ctx.DEPARTMENT_LEAD);
    expect(leadView.map((row) => row.name)).toEqual(["Media budget"]);

    const ownerView = await listBudgets(fixture.ctx.OWNER);
    expect(ownerView).toHaveLength(3);
  });
});
