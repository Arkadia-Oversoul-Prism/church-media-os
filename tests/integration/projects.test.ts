import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";
import {
  PROJECT_TRANSITIONS,
  addDeliverable,
  createProject,
  getProjectDetail,
  listProjects,
  transitionDeliverable,
  transitionProject,
  updateProject,
  writeBrief,
} from "@/lib/domain/projects";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

async function draftProject(ctx: AuthContext = fixture.ctx.OWNER, code = "EASTER-2027") {
  return createProject(ctx, {
    code,
    title: "Easter Sunday broadcast",
    summary: "Three-camera live broadcast with a highlights reel.",
  });
}

async function brief(ctx: AuthContext = fixture.ctx.OWNER, projectId?: string) {
  const project = projectId ? { id: projectId } : await draftProject(ctx);
  return writeBrief(ctx, {
    projectId: project.id,
    objective: "Broadcast the Easter service to the online congregation.",
    audience: "Remote members and first-time visitors.",
    keyMessage: "The tomb is empty.",
  });
}

async function plannedProject(ctx: AuthContext = fixture.ctx.OWNER) {
  const project = await draftProject(ctx);
  await brief(ctx, project.id);
  const deliverable = await addDeliverable(ctx, {
    projectId: project.id,
    kind: "VIDEO",
    title: "Highlights reel",
    quantity: 1,
  });
  await transitionProject(ctx, { projectId: project.id, to: "PLANNED" });
  return { project, deliverable };
}

describe("project creation", () => {
  it("creates a draft project and records the act", async () => {
    const project = await draftProject();

    expect(project.status).toBe("DRAFT");
    expect(project.code).toBe("EASTER-2027");
    expect(await activityCount(fixture.institutionId, "project.created")).toBe(1);
  });

  it("refuses a duplicate code in the same institution regardless of case", async () => {
    await draftProject();

    await expect(draftProject(fixture.ctx.OWNER, "easter-2027")).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.project.count({ where: { institutionId: fixture.institutionId } })).toBe(1);
  });

  it("refuses a viewer and a volunteer", async () => {
    await expect(draftProject(fixture.ctx.VIEWER)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(draftProject(fixture.ctx.VOLUNTEER)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await prisma.project.count({ where: { institutionId: fixture.institutionId } })).toBe(0);
  });

  it("keeps project codes separate per institution", async () => {
    await draftProject();

    const other = await createFixture();
    const created = await createProject(other.ctx.OWNER, { code: "EASTER-2027", title: "Other institution project" });

    expect(created.institutionId).toBe(other.institutionId);
    expect(await prisma.project.count()).toBeGreaterThanOrEqual(2);
  });
});

describe("creative brief", () => {
  it("records revision 1 and then appends revision 2 without overwriting", async () => {
    const project = await draftProject();

    await brief(fixture.ctx.OWNER, project.id);
    await writeBrief(fixture.ctx.OWNER, {
      projectId: project.id,
      objective: "Broadcast the Easter service, now with a signed-language stream.",
      audience: "Remote members and Deaf members.",
      keyMessage: "The tomb is empty.",
    });

    const briefs = await prisma.creativeBrief.findMany({ where: { projectId: project.id }, orderBy: { version: "asc" } });
    expect(briefs.map((row) => row.version)).toEqual([1, 2]);
    expect(briefs[0].audience).toBe("Remote members and first-time visitors.");
    expect(await activityCount(fixture.institutionId, "project.brief_written")).toBe(2);
  });

  it("refuses a brief written by a volunteer", async () => {
    const project = await draftProject();

    await expect(brief(fixture.ctx.VOLUNTEER, project.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await prisma.creativeBrief.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("refuses a department lead writing outside their department", async () => {
    const project = await createProject(fixture.ctx.OWNER, {
      code: "SOUND-01",
      title: "Sound desk rebuild",
      departmentId: fixture.departments.sound,
    });

    await expect(brief(fixture.ctx.DEPARTMENT_LEAD, project.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("project lifecycle", () => {
  it("refuses to plan a project with no brief", async () => {
    const project = await draftProject();
    // A deliverable is present so the brief is the only missing prerequisite.
    await addDeliverable(fixture.ctx.OWNER, { projectId: project.id, kind: "VIDEO", title: "Highlights reel" });

    await expect(transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "PLANNED" })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).status).toBe("DRAFT");
  });

  it("refuses to plan a project with no deliverable", async () => {
    const project = await draftProject();
    await brief(fixture.ctx.OWNER, project.id);

    await expect(transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "PLANNED" })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("walks the permitted path to complete and stamps the completion time", async () => {
    const { project, deliverable } = await plannedProject();

    await transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "IN_PRODUCTION" });
    await transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "IN_PROGRESS" });
    await transitionDeliverable(fixture.ctx.OWNER, {
      deliverableId: deliverable.id,
      to: "DELIVERED",
      deliveryNote: "Reel exported to the media library.",
    });
    await transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "IN_REVIEW" });
    const completed = await transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "COMPLETE" });

    expect(completed.status).toBe("COMPLETE");
    expect(completed.completedAt).not.toBeNull();
  });

  it("refuses a jump that is not in the transition map", async () => {
    const project = await draftProject();

    await expect(transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "COMPLETE" })).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "IN_PRODUCTION" })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("refuses to complete while a deliverable is still open", async () => {
    const { project, deliverable } = await plannedProject();
    await transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "IN_PRODUCTION" });
    await transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "IN_REVIEW" });

    await expect(transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "COMPLETE" })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await prisma.projectDeliverable.findUniqueOrThrow({ where: { id: deliverable.id } })).state).toBe("PLANNED");
  });

  it("requires a reason to cancel and closes the project to further moves", async () => {
    const project = await draftProject();

    await expect(
      transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "CANCELLED", reason: "short" }),
    ).rejects.toBeInstanceOf(ConflictError);

    const cancelled = await transitionProject(fixture.ctx.OWNER, {
      projectId: project.id,
      to: "CANCELLED",
      reason: "The venue was withdrawn by the landlord.",
    });
    expect(cancelled.cancellationReason).toContain("landlord");

    await expect(
      transitionProject(fixture.ctx.OWNER, { projectId: project.id, to: "PLANNED" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("declares COMPLETE and CANCELLED as terminal", async () => {
    expect(PROJECT_TRANSITIONS.COMPLETE).toEqual([]);
    expect(PROJECT_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it("refuses an update on a closed project", async () => {
    const { project } = await plannedProject();
    await transitionProject(fixture.ctx.OWNER, {
      projectId: project.id,
      to: "CANCELLED",
      reason: "Superseded by a later broadcast.",
    });

    await expect(
      updateProject(fixture.ctx.OWNER, { projectId: project.id, title: "Renamed after close" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("deliverables", () => {
  it("requires evidence before a deliverable is delivered", async () => {
    const { deliverable } = await plannedProject();
    await transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "IN_PROGRESS" });

    await expect(
      transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "DELIVERED" }),
    ).rejects.toBeInstanceOf(ConflictError);

    const delivered = await transitionDeliverable(fixture.ctx.OWNER, {
      deliverableId: deliverable.id,
      to: "DELIVERED",
      deliveryNote: "Reel handed to the communications team.",
    });
    expect(delivered.state).toBe("DELIVERED");
    expect(delivered.deliveredAt).not.toBeNull();
    expect(delivered.deliveredById).toBe(fixture.ctx.OWNER.user.id);
  });

  it("refuses self-acceptance and accepts from a second identity", async () => {
    const { deliverable } = await plannedProject();
    await transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "IN_PROGRESS" });
    await transitionDeliverable(fixture.ctx.OWNER, {
      deliverableId: deliverable.id,
      to: "DELIVERED",
      deliveryNote: "Reel exported.",
    });

    await expect(
      transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "ACCEPTED" }),
    ).rejects.toBeInstanceOf(ConflictError);

    const accepted = await transitionDeliverable(fixture.ctx.ADMIN, { deliverableId: deliverable.id, to: "ACCEPTED" });
    expect(accepted.state).toBe("ACCEPTED");
    expect(accepted.acceptedById).toBe(fixture.ctx.ADMIN.user.id);
  });

  it("refuses an illegal deliverable move", async () => {
    const { deliverable } = await plannedProject();

    await expect(
      transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "ACCEPTED" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a media asset from another institution", async () => {
    const { deliverable } = await plannedProject();
    const other = await createFixture();
    const asset = await prisma.mediaAsset.create({
      data: {
        institutionId: other.institutionId,
        title: "Foreign master",
        originalFilename: "foreign.txt",
        mediaType: "VIDEO",
        uploadedById: other.ctx.OWNER.user.id,
      },
    });
    await transitionDeliverable(fixture.ctx.OWNER, { deliverableId: deliverable.id, to: "IN_PROGRESS" });

    await expect(
      transitionDeliverable(fixture.ctx.OWNER, {
        deliverableId: deliverable.id,
        to: "DELIVERED",
        mediaAssetId: asset.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("tenant isolation and discovery", () => {
  it("does not resolve a project from another institution", async () => {
    const project = await draftProject();
    const other = await createFixture();

    await expect(getProjectDetail(other.ctx.OWNER, project.id)).resolves.toBeNull();
    await expect(transitionProject(other.ctx.OWNER, { projectId: project.id, to: "CANCELLED", reason: "not ours to cancel" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("lists only this institution's projects and filters by status", async () => {
    const { project } = await plannedProject();
    await draftProject(fixture.ctx.OWNER, "CHRISTMAS-2027");
    const other = await createFixture();
    await createProject(other.ctx.OWNER, { code: "FOREIGN-01", title: "Foreign project" });

    const all = await listProjects(fixture.ctx.VIEWER);
    const planned = await listProjects(fixture.ctx.VIEWER, { status: "PLANNED" });

    expect(all).toHaveLength(2);
    expect(all.every((row) => row.institutionId === fixture.institutionId)).toBe(true);
    expect(planned.map((row) => row.id)).toEqual([project.id]);
  });

  it("returns the detail with brief revisions, deliverables and accountability", async () => {
    const { project, deliverable } = await plannedProject();

    const detail = await getProjectDetail(fixture.ctx.OWNER, project.id);

    expect(detail?.briefs).toHaveLength(1);
    expect(detail?.deliverables.map((row) => row.id)).toEqual([deliverable.id]);
    expect(detail?.activity.length).toBeGreaterThanOrEqual(4);
    expect(detail?.activity[0].action).toBe("project.transitioned");
  });

  it("links a production task to the project it serves", async () => {
    const { project } = await plannedProject();
    await prisma.productionTask.create({
      data: {
        institutionId: fixture.institutionId,
        projectId: project.id,
        title: "Rig three cameras",
        createdById: fixture.ctx.OWNER.user.id,
      },
    });

    const detail = await getProjectDetail(fixture.ctx.OWNER, project.id);
    expect(detail?.tasks.map((task) => task.title)).toEqual(["Rig three cameras"]);
  });
});
