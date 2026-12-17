import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/lib/errors";
import { createTask, updateTaskStatus } from "@/lib/domain/tasks";
import { prisma } from "@/lib/db";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

describe("production tasks", () => {
  it("links a task to its service and department", async () => {
    const task = await createTask(fixture.ctx.DEPARTMENT_LEAD, {
      title: "Confirm camera positions",
      serviceId: fixture.serviceId,
      departmentId: fixture.departments.media,
      priority: "HIGH",
      status: "TODO",
    });

    expect(task.serviceId).toBe(fixture.serviceId);
    expect(task.departmentId).toBe(fixture.departments.media);

    const persisted = await prisma.productionTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(persisted.institutionId).toBe(fixture.institutionId);
  });

  it("lets a volunteer complete a task assigned to their membership", async () => {
    const task = await createTask(fixture.ctx.DEPARTMENT_LEAD, {
      title: "Charge microphones",
      serviceId: fixture.serviceId,
      priority: "NORMAL",
      status: "TODO",
      assigneeMembershipId: fixture.memberships.VOLUNTEER,
    });

    const updated = await updateTaskStatus(fixture.ctx.VOLUNTEER, {
      taskId: task.id,
      status: "COMPLETED",
      completionNotes: "All packs charged.",
    });

    expect(updated.status).toBe("COMPLETED");
    expect(updated.completionNotes).toBe("All packs charged.");
    expect(await activityCount(fixture.institutionId, "task.completed")).toBe(1);
  });

  it("refuses a volunteer updating a task assigned to someone else", async () => {
    const task = await createTask(fixture.ctx.DEPARTMENT_LEAD, {
      title: "Brief the team",
      serviceId: fixture.serviceId,
      priority: "NORMAL",
      status: "TODO",
      assigneeMembershipId: fixture.memberships.ADMIN,
    });

    await expect(
      updateTaskStatus(fixture.ctx.VOLUNTEER, { taskId: task.id, status: "COMPLETED" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("does not record activity when a task update is rejected", async () => {
    const task = await createTask(fixture.ctx.DEPARTMENT_LEAD, {
      title: "Brief the team",
      serviceId: fixture.serviceId,
      priority: "NORMAL",
      status: "TODO",
      assigneeMembershipId: fixture.memberships.ADMIN,
    });
    const before = await activityCount(fixture.institutionId);

    await expect(
      updateTaskStatus(fixture.ctx.VOLUNTEER, { taskId: task.id, status: "COMPLETED" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await activityCount(fixture.institutionId)).toBe(before);
  });
});
