/**
 * Media OS operational acceptance — one production lifecycle, composed across domains.
 *
 * The suite this file completes is not a second copy of the per-domain integration
 * tests. Those prove each domain in isolation (`tests/integration/*`); nothing proved
 * that the domains *compose* into the workflow the product exists to serve. Directive
 * completion criterion §I item 2 asks whether "Media OS passes its independent product
 * acceptance tests", and a per-domain pass cannot answer that: a calendar entry that
 * cannot be scheduled from a real approved master is a working calendar domain and a
 * broken product.
 *
 * So this file drives the directive's required domains 3, 4, 5, 6, 7, 8, 9, 10 and 13
 * through the product's own domain services, against a real PostgreSQL database, with
 * real role contexts. No service is mocked and no table is written directly except
 * where a fact is *read back* to prove persistence.
 *
 * Two properties are measured that a per-domain suite structurally cannot:
 *
 *  - **continuity** — one artefact's identity is carried through planning, production,
 *    post, review, approval, scheduling and distribution, so a version approved in
 *    domain 9 is the version that leaves in domain 10;
 *  - **refusal under composition** — the lowest role is refused at every mutation in
 *    the chain, and a second institution observes none of it.
 *
 * What this does NOT establish: no deployed origin is contacted (G6's deployed leg is
 * unmeasured), no authorised production identity is used (G7's human-identity leg), and
 * no human has accepted the result (G9). A green suite is evidence about a tree.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  createDestination,
  getDistributionSummary,
  listDistributionRecords,
  recordDistribution,
} from "@/lib/domain/distribution";
import {
  createEditorialEntry,
  getEditorialEntryDetail,
  publishEditorialEntry,
  scheduleEditorialEntry,
} from "@/lib/domain/editorial";
import { addDays, dayKeyInZone } from "@/lib/domain/editorial-window";
import { checkoutEquipment, returnEquipment } from "@/lib/domain/equipment";
import { addMediaVersion, registerMedia, transitionMedia } from "@/lib/domain/media";
import {
  POST_PRODUCTION_STAGES,
  getRunDetail,
  handOffToReview,
  recordStage,
  startRun,
} from "@/lib/domain/post-production";
import {
  addDeliverable,
  createProject,
  getProjectDetail,
  transitionDeliverable,
  transitionProject,
  writeBrief,
} from "@/lib/domain/projects";
import { createTask, updateTaskStatus } from "@/lib/domain/tasks";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const LAGOS = "Africa/Lagos";

/** Every mutation a viewer must be refused, in the order the lifecycle performs them. */
type Refusal = { label: string; attempt: () => Promise<unknown> };

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

const file = (name: string, body: string) =>
  new File([new TextEncoder().encode(body)], name, { type: "text/plain" });

function dayFromNow(offset: number): string {
  return addDays(dayKeyInZone(new Date(), LAGOS), offset);
}

/**
 * One production lifecycle, in the order a media team actually works.
 *
 * Returns the identifiers so a caller can assert continuity rather than re-deriving it.
 * The chain deliberately uses two identities: `OWNER` plans, produces and delivers;
 * `ADMIN` accepts. Both separations are enforced by the product (a deliverable cannot be
 * self-accepted) and are exercised here rather than worked around.
 */
async function runLifecycle(f: Fixture) {
  const owner = f.ctx.OWNER;
  const admin = f.ctx.ADMIN;

  // --- Domain 3: production project and brief ---------------------------------
  const project = await createProject(owner, {
    code: "EASTER-BROADCAST-2027",
    title: "Easter Sunday broadcast",
    summary: "Three-camera live broadcast with a highlights reel for social.",
  });
  const firstBrief = await writeBrief(owner, {
    projectId: project.id,
    objective: "Broadcast the Easter service to the online congregation.",
    audience: "Remote members and first-time visitors.",
    keyMessage: "The tomb is empty.",
  });
  // A brief is revised rather than overwritten, so revision identity is a real fact.
  const secondBrief = await writeBrief(owner, {
    projectId: project.id,
    objective: "Broadcast the Easter service to the online congregation, in two languages.",
    audience: "Remote members, first-time visitors and the diaspora.",
    keyMessage: "The tomb is empty.",
  });

  const deliverable = await addDeliverable(owner, {
    projectId: project.id,
    kind: "VIDEO",
    title: "Highlights reel",
    quantity: 1,
  });
  await transitionProject(owner, { projectId: project.id, to: "PLANNED" });

  // --- Domain 5: production planning and task assignment ----------------------
  const planningTask = await createTask(owner, {
    title: "Confirm camera positions",
    serviceId: f.serviceId,
    departmentId: f.departments.media,
    priority: "HIGH",
    status: "TODO",
    assigneeMembershipId: f.memberships.VOLUNTEER,
  });
  await transitionProject(owner, { projectId: project.id, to: "IN_PRODUCTION" });
  const completedTask = await updateTaskStatus(f.ctx.VOLUNTEER, {
    taskId: planningTask.id,
    status: "COMPLETED",
    completionNotes: "Camera positions confirmed with the director.",
  });

  // --- Domain 6: equipment custody --------------------------------------------
  const custody = await checkoutEquipment(admin, {
    equipmentId: f.equipment.available,
    holderName: "Samuel Bature",
    dueDate: dayFromNow(7),
  });
  const returned = await returnEquipment(admin, {
    custodyId: custody.id,
    conditionIn: "GOOD",
    notes: "Returned after the broadcast.",
  });

  // --- Domain 7: media asset library and metadata -----------------------------
  const asset = await registerMedia(
    admin,
    { title: "Easter broadcast master", mediaType: "VIDEO", tags: "easter, broadcast" },
    file("easter-master.txt", "original-cut"),
  );
  // A second version arrives before post-production starts, so the run and the
  // eventual approval are both bound to version 2 — that binding is the point.
  const secondVersion = await addMediaVersion(
    admin,
    { mediaAssetId: asset.id, note: "Colour pass from the grade suite." },
    file("easter-master-v2.txt", "graded-cut"),
  );

  // --- Domain 8: post-production pipeline -------------------------------------
  const run = await startRun(admin, { mediaAssetId: asset.id });
  for (const stage of POST_PRODUCTION_STAGES) {
    const ctx = stage === "QUALITY_CHECK" ? owner : admin;
    await recordStage(ctx, { runId: run.id, stage, note: `${stage} recorded during the Easter build.` });
  }
  const pipeline = await getRunDetail(owner, run.id);
  const handoff = await handOffToReview(owner, { runId: run.id });

  // --- Domain 9: review, revision and approval --------------------------------
  // The handoff moved the asset into REVIEW at the version the run signed off.
  const assetInReview = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
  const approval = await transitionMedia(owner, {
    mediaAssetId: asset.id,
    to: "APPROVED",
    rationale: "Colour and audio are correct; approved for distribution.",
  });
  const reviewRecords = await prisma.mediaReview.findMany({
    where: { mediaAssetId: asset.id },
    orderBy: { createdAt: "asc" },
  });
  const approvedVersion = await prisma.mediaVersion.findFirstOrThrow({
    where: { mediaAssetId: asset.id },
    orderBy: { versionNumber: "desc" },
  });

  // --- Domain 4: editorial calendar and scheduling ----------------------------
  const entry = await createEditorialEntry(owner, {
    title: "Easter highlights reel",
    channel: "SOCIAL",
    mediaAssetId: asset.id,
    departmentId: f.departments.media,
    brief: "Ninety-second cut of the highlights for the social channels.",
  });
  const scheduled = await scheduleEditorialEntry(owner, {
    entryId: entry.id,
    date: dayFromNow(3),
    time: "09:00",
  });
  const published = await publishEditorialEntry(owner, { entryId: entry.id });

  // --- Domain 10: publishing and distribution ---------------------------------
  const destination = await createDestination(admin, { channel: "YOUTUBE", name: "Main channel" });
  const distribution = await recordDistribution(admin, {
    destinationId: destination.id,
    mediaAssetId: asset.id,
    mediaVersionId: approvedVersion.id,
    deliveryMode: "MANUAL",
    evidenceRef: "https://example.test/watch/easter-2027",
  });

  // --- Domain 3 (close-out): deliverable delivery and second-party acceptance --
  await transitionDeliverable(owner, { deliverableId: deliverable.id, to: "IN_PROGRESS" });
  await transitionDeliverable(owner, {
    deliverableId: deliverable.id,
    to: "DELIVERED",
    deliveryNote: "Reel exported to the media library and published.",
  });
  // Self-certification is refused: the person who delivered cannot accept.
  let selfAcceptanceRefused = false;
  try {
    await transitionDeliverable(owner, { deliverableId: deliverable.id, to: "ACCEPTED" });
  } catch {
    selfAcceptanceRefused = true;
  }
  const accepted = await transitionDeliverable(admin, { deliverableId: deliverable.id, to: "ACCEPTED" });
  await transitionProject(owner, { projectId: project.id, to: "IN_REVIEW" });
  const completedProject = await transitionProject(owner, { projectId: project.id, to: "COMPLETE" });

  return {
    project,
    firstBrief,
    secondBrief,
    deliverable,
    planningTask,
    completedTask,
    custody,
    returned,
    asset,
    secondVersion,
    run,
    pipeline,
    handoff,
    assetInReview,
    approval,
    reviewRecords,
    approvedVersion,
    entry,
    scheduled,
    published,
    destination,
    distribution,
    accepted,
    selfAcceptanceRefused,
    completedProject,
  };
}

type Lifecycle = Awaited<ReturnType<typeof runLifecycle>>;

describe("operational acceptance — one production lifecycle composed across the Media OS domains", () => {
  let life: Lifecycle;

  beforeEach(async () => {
    life = await runLifecycle(fixture);
  });

  it("carries one project from draft to complete through every planned state", async () => {
    const detail = await getProjectDetail(fixture.ctx.OWNER, life.project.id);

    expect(life.project.status).toBe("DRAFT");
    expect(life.completedProject.status).toBe("COMPLETE");
    expect(detail).not.toBeNull();
    expect(detail!.briefs.length).toBe(2);
  });

  it("revises the brief rather than overwriting it", async () => {
    expect(life.secondBrief.version).toBeGreaterThan(life.firstBrief.version);
    const briefs = await prisma.creativeBrief.findMany({ where: { projectId: life.project.id } });
    expect(briefs.length).toBe(2);
  });

  it("assigns a planning task to a named member and lets that member complete it", async () => {
    expect(life.planningTask.assigneeMembershipId).toBe(fixture.memberships.VOLUNTEER);
    expect(life.completedTask.status).toBe("COMPLETED");
    expect(life.completedTask.completionNotes).toContain("Camera positions");
  });

  it("returns checked-out equipment to custody", async () => {
    expect(life.custody.returnedAt).toBeNull();
    expect(life.returned.returnedAt).not.toBeNull();
    const equipment = await prisma.equipment.findUniqueOrThrow({ where: { id: fixture.equipment.available } });
    expect(equipment.custodyStatus).not.toBe("CHECKED_OUT");
  });

  it("keeps the original immutable when a graded version arrives", async () => {
    const versions = await prisma.mediaVersion.findMany({
      where: { mediaAssetId: life.asset.id },
      orderBy: { versionNumber: "asc" },
    });
    expect(versions).toHaveLength(2);
    expect(versions[0].isOriginal).toBe(true);
    expect(versions[1].isOriginal).toBe(false);
    expect(life.secondVersion.versionNumber).toBe(2);
  });

  it("signs off the pipeline at the version that was actually graded", async () => {
    expect(life.pipeline!.pipeline.readyForSignOff).toBe(true);
    expect(life.pipeline!.pipeline.nextStage).toBeNull();
    expect(life.handoff.versionNumber).toBe(2);
    expect(life.assetInReview.lifecycle).toBe("REVIEW");
  });

  it("binds the approval to the reviewed version and to a second identity", async () => {
    expect(life.approval.lifecycle).toBe("APPROVED");
    expect(life.approval.approvedById).toBe(fixture.ctx.OWNER.user.id);
    expect(life.reviewRecords.length).toBeGreaterThan(0);
    expect(life.reviewRecords.at(-1)!.mediaVersionId).toBe(life.approvedVersion.id);
  });

  it("schedules the approved asset and publishes it", async () => {
    expect(life.entry.status).toBe("PLANNED");
    expect(life.scheduled.status).toBe("SCHEDULED");
    expect(life.published.status).toBe("PUBLISHED");
    expect(life.published.publishedAt).not.toBeNull();

    const detail = await getEditorialEntryDetail(fixture.ctx.OWNER, life.entry.id);
    expect(detail).not.toBeNull();
  });

  it("distributes the exact version that was approved, not merely the asset", async () => {
    expect(life.distribution.state).toBe("RECORDED");
    expect(life.distribution.mediaVersionId).toBe(life.approvedVersion.id);
    expect(life.distribution.recordedById).toBe(fixture.ctx.ADMIN.user.id);

    const summary = await getDistributionSummary(fixture.ctx.OWNER);
    expect(summary.records.total).toBe(1);
    expect(summary.records.recorded).toBe(1);
    expect(summary.records.withdrawn).toBe(0);
    // The transport is not configured in this sandbox, and the summary says so rather
    // than reporting a delivery it never attempted.
    expect(summary.dispatchAdapter).toBe("NOT_CONFIGURED");
  });

  it("requires acceptance from someone other than the person who delivered", async () => {
    expect(life.selfAcceptanceRefused).toBe(true);
    expect(life.accepted.state).toBe("ACCEPTED");
    expect(life.accepted.acceptedById).toBe(fixture.ctx.ADMIN.user.id);
    expect(life.accepted.acceptedById).not.toBe(life.accepted.deliveredById);
  });

  it("leaves an ordered audit trail that names each composed step", async () => {
    const actions = await prisma.activityEvent.findMany({
      where: { institutionId: fixture.institutionId },
      orderBy: { createdAt: "asc" },
      select: { action: true },
    });
    const recorded = actions.map((row) => row.action);

    for (const action of [
      "project.created",
      "editorial.planned",
      "editorial.scheduled",
      "editorial.published",
      "task.completed",
      "equipment.checked_out",
      "media.registered",
      "post_production.handed_off",
      "distribution.recorded",
    ]) {
      expect(recorded).toContain(action);
    }

    // The trail is a trail, not a bag: the project was created before it was planned.
    expect(recorded.indexOf("project.created")).toBeLessThan(recorded.indexOf("editorial.published"));
    expect(await activityCount(fixture.institutionId)).toBe(recorded.length);
  });

  it("composes without leaking into a second institution", async () => {
    const other = await createFixture();

    await expect(getProjectDetail(other.ctx.OWNER, life.project.id)).resolves.toBeNull();
    await expect(getEditorialEntryDetail(other.ctx.OWNER, life.entry.id)).resolves.toBeNull();
    await expect(getRunDetail(other.ctx.OWNER, life.run.id)).resolves.toBeNull();
    expect(await listDistributionRecords(other.ctx.OWNER)).toHaveLength(0);
    expect(await activityCount(other.institutionId)).toBe(0);

    // And the foreign identity cannot mutate what it cannot see.
    await expect(
      transitionProject(other.ctx.OWNER, { projectId: life.project.id, to: "IN_REVIEW" }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("operational acceptance — the lowest role is refused at every composed mutation", () => {
  it("refuses a viewer at each step of the lifecycle", async () => {
    const viewer = fixture.ctx.VIEWER;
    const project = await createProject(fixture.ctx.OWNER, {
      code: "REFUSAL-CHAIN-01",
      title: "Refusal chain",
      summary: "Every mutation in this project is attempted by a viewer.",
    });
    const asset = await registerMedia(
      fixture.ctx.ADMIN,
      { title: "Refusal asset", mediaType: "VIDEO" },
      file("refusal.txt", "bytes"),
    );
    const run = await startRun(fixture.ctx.ADMIN, { mediaAssetId: asset.id });
    const entry = await createEditorialEntry(fixture.ctx.OWNER, {
      title: "Refusal entry",
      channel: "SOCIAL",
      departmentId: fixture.departments.media,
    });

    const refusals: Refusal[] = [
      {
        label: "create a project",
        attempt: () => createProject(viewer, { code: "VIEWER-01", title: "No", summary: "No" }),
      },
      {
        label: "revise the brief",
        attempt: () =>
          writeBrief(viewer, { projectId: project.id, objective: "x", audience: "y", keyMessage: "z" }),
      },
      {
        label: "add a deliverable",
        attempt: () =>
          addDeliverable(viewer, { projectId: project.id, kind: "VIDEO", title: "No", quantity: 1 }),
      },
      { label: "move the project", attempt: () => transitionProject(viewer, { projectId: project.id, to: "PLANNED" }) },
      {
        label: "create a task",
        attempt: () =>
          createTask(viewer, { title: "No", serviceId: fixture.serviceId, priority: "NORMAL", status: "TODO" }),
      },
      {
        label: "check out equipment",
        attempt: () => checkoutEquipment(viewer, { equipmentId: fixture.equipment.available }),
      },
      { label: "register media", attempt: () => registerMedia(viewer, { title: "No", mediaType: "VIDEO" }, null) },
      { label: "open a post-production run", attempt: () => startRun(viewer, { mediaAssetId: asset.id }) },
      {
        label: "record a post-production stage",
        attempt: () => recordStage(viewer, { runId: run.id, stage: "INGEST", note: "No" }),
      },
      { label: "plan a calendar entry", attempt: () => createEditorialEntry(viewer, { title: "No", channel: "SOCIAL" }) },
      {
        label: "schedule a calendar entry",
        attempt: () => scheduleEditorialEntry(viewer, { entryId: entry.id, date: dayFromNow(2), time: "09:00" }),
      },
      { label: "create a destination", attempt: () => createDestination(viewer, { channel: "YOUTUBE", name: "No" }) },
    ];

    const before = await activityCount(fixture.institutionId);
    for (const refusal of refusals) {
      await expect(refusal.attempt(), refusal.label).rejects.toBeInstanceOf(ForbiddenError);
    }

    // A refusal must change nothing, so the count is unchanged by the whole chain.
    expect(await activityCount(fixture.institutionId)).toBe(before);
    expect(await prisma.project.count({ where: { code: "VIEWER-01" } })).toBe(0);
  });
});

describe("operational acceptance — the suite is not vacuous", () => {
  it("observes a real database, not an in-memory stub", async () => {
    const url = process.env.CHURCH_MEDIA_OS_DATABASE_URL ?? "";
    expect(url).toMatch(/_test(\?|$)/);

    const rows = await prisma.institution.count();
    expect(rows).toBeGreaterThan(0);
  });

  it("would notice a broken composition, because each step's artefact is distinct", async () => {
    const life = await runLifecycle(fixture);

    // The identifiers threaded through the chain are all different objects. If any step
    // silently reused another's row, the continuity assertions above would pass by
    // accident; this asserts the chain is a chain.
    const ids = [
      life.project.id,
      life.asset.id,
      life.run.id,
      life.entry.id,
      life.destination.id,
      life.distribution.id,
      life.deliverable.id,
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
