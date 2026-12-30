import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import type { AuthContext } from "@/lib/auth/context";
import { prisma } from "@/lib/db";
import {
  completeExportRequest,
  declareRetentionPolicy,
  decideDataSubjectRequest,
  executeErasure,
  getDataProtectionOverview,
  getRedactionLedger,
  listEligibleSubjects,
  openDataSubjectRequest,
} from "@/lib/domain/data-protection";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

/** A second institution, used only to prove that a foreign request is indistinguishable from an absent one. */
async function secondTenant(): Promise<{ ctx: AuthContext; institutionId: string; userId: string }> {
  const suffix = randomUUID().slice(0, 8);
  const institution = await prisma.institution.create({
    data: {
      slug: `test-foreign-${suffix}`,
      name: "Foreign Chapel",
      location: "Elsewhere",
      country: "Nigeria",
      departmentName: "Media",
      currency: "NGN",
      timezone: "Africa/Lagos",
    },
  });
  const role = await prisma.role.create({
    data: { institutionId: institution.id, key: "OWNER", name: "Owner" },
  });
  const user = await prisma.user.create({
    data: {
      firebaseUid: `test:foreign:${suffix}`,
      email: `owner@test-foreign-${suffix}.test`,
      displayName: `Foreign Owner ${suffix}`,
      activeInstitutionId: institution.id,
    },
  });
  const membership = await prisma.membership.create({
    data: { institutionId: institution.id, userId: user.id, roleId: role.id, status: "ACTIVE" },
  });
  return {
    institutionId: institution.id,
    userId: user.id,
    ctx: {
      user: {
        id: user.id,
        firebaseUid: user.firebaseUid,
        email: user.email,
        displayName: user.displayName,
        activeInstitutionId: institution.id,
      },
      membership: { id: membership.id, role: "OWNER", departmentId: null, title: null },
      institution: {
        id: institution.id,
        name: institution.name,
        slug: institution.slug,
        location: institution.location,
        country: institution.country,
        currency: institution.currency,
        timezone: institution.timezone,
        departmentName: institution.departmentName,
        isDemo: institution.isDemo,
      },
    },
  };
}

async function approvedRequest(
  kind: "EXPORT" | "ERASURE",
  subjectUserId: string,
): Promise<string> {
  const request = await openDataSubjectRequest(fixture.ctx.OWNER, {
    subjectUserId,
    kind,
    reason: "Subject asked the institution to act on their data.",
  });
  await decideDataSubjectRequest(fixture.ctx.OWNER, {
    requestId: request.id,
    decision: "APPROVE",
  });
  return request.id;
}

describe("retention policy is declared by a manager and read against real records", () => {
  it("starts fully undeclared: no policy is not a policy of zero", async () => {
    const overview = await getDataProtectionOverview(fixture.ctx.OWNER);
    expect(overview.retention.undeclaredCount).toBe(4);
    expect(overview.retention.dueForReviewCount).toBe(0);
    expect(overview.retention.assessedCount).toBe(0);
  });

  it("declares a policy, audits the declaration, and narrows the undeclared set", async () => {
    const before = await activityCount(fixture.institutionId);
    await declareRetentionPolicy(fixture.ctx.OWNER, {
      retentionClass: "ACTIVITY_AUDIT",
      retainDays: 365,
      basis: "Institutional accountability minimum",
    });

    const overview = await getDataProtectionOverview(fixture.ctx.OWNER);
    expect(overview.retention.undeclaredCount).toBe(3);
    expect(overview.retention.assessedCount).toBe(1);
    const row = overview.retention.rows.find((entry) => entry.retentionClass === "ACTIVITY_AUDIT");
    expect(row).toMatchObject({ basis: "DECLARED", retainDays: 365, dueForReview: false });
    expect(await activityCount(fixture.institutionId)).toBe(before + 1);
  });

  it("re-declaring the same class updates it rather than creating a second policy", async () => {
    await declareRetentionPolicy(fixture.ctx.OWNER, {
      retentionClass: "MEDIA_METADATA",
      retainDays: 365,
      basis: "First declaration",
    });
    await declareRetentionPolicy(fixture.ctx.ADMIN, {
      retentionClass: "MEDIA_METADATA",
      retainDays: 30,
      basis: "Revised declaration",
    });
    const stored = await prisma.retentionPolicy.findMany({
      where: { institutionId: fixture.institutionId, retentionClass: "MEDIA_METADATA" },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0].retainDays).toBe(30);
  });

  it("refuses a department lead and a viewer", async () => {
    for (const ctx of [fixture.ctx.DEPARTMENT_LEAD, fixture.ctx.VOLUNTEER, fixture.ctx.VIEWER]) {
      await expect(
        declareRetentionPolicy(ctx, {
          retentionClass: "ACTIVITY_AUDIT",
          retainDays: 365,
          basis: "Not mine to declare",
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("refuses to read the data-protection surface without the read permission", async () => {
    await expect(getDataProtectionOverview(fixture.ctx.DEPARTMENT_LEAD)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("a subject request is a human decision, not an automatic one", () => {
  it("opens an export request and refuses a duplicate open request", async () => {
    await openDataSubjectRequest(fixture.ctx.OWNER, {
      subjectUserId: fixture.ctx.VOLUNTEER.user.id,
      kind: "EXPORT",
    });
    await expect(
      openDataSubjectRequest(fixture.ctx.OWNER, {
        subjectUserId: fixture.ctx.VOLUNTEER.user.id,
        kind: "EXPORT",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses an erasure request that does not state a reason", async () => {
    await expect(
      openDataSubjectRequest(fixture.ctx.OWNER, {
        subjectUserId: fixture.ctx.VOLUNTEER.user.id,
        kind: "ERASURE",
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("refuses to complete an export before it is decided", async () => {
    const request = await openDataSubjectRequest(fixture.ctx.OWNER, {
      subjectUserId: fixture.ctx.VOLUNTEER.user.id,
      kind: "EXPORT",
    });
    await expect(completeExportRequest(fixture.ctx.OWNER, request.id)).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses a refusal with no recorded reason", async () => {
    const request = await openDataSubjectRequest(fixture.ctx.OWNER, {
      subjectUserId: fixture.ctx.VOLUNTEER.user.id,
      kind: "EXPORT",
    });
    await expect(
      decideDataSubjectRequest(fixture.ctx.OWNER, { requestId: request.id, decision: "REFUSE" }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("lets a member open their own export request without an administrator", async () => {
    const request = await openDataSubjectRequest(fixture.ctx.VOLUNTEER, {
      subjectUserId: fixture.ctx.VOLUNTEER.user.id,
      kind: "EXPORT",
    });
    expect(request.subjectUserId).toBe(fixture.ctx.VOLUNTEER.user.id);
    expect(request.state).toBe("RECEIVED");
  });

  it("does not let a member open a request about somebody else, or erase themselves", async () => {
    await expect(
      openDataSubjectRequest(fixture.ctx.VOLUNTEER, {
        subjectUserId: fixture.ctx.VIEWER.user.id,
        kind: "EXPORT",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      openDataSubjectRequest(fixture.ctx.VOLUNTEER, {
        subjectUserId: fixture.ctx.VOLUNTEER.user.id,
        kind: "ERASURE",
        reason: "I would like my own record erased.",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("reports a request as decided and then terminal", async () => {
    const requestId = await approvedRequest("EXPORT", fixture.ctx.VOLUNTEER.user.id);
    await expect(
      decideDataSubjectRequest(fixture.ctx.OWNER, { requestId, decision: "APPROVE" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("export answers with what is held, and says what it did not look at", () => {
  it("reports IDENTITY_ONLY for a member with no activity and no volunteer record", async () => {
    const requestId = await approvedRequest("EXPORT", fixture.ctx.VIEWER.user.id);
    const exported = await completeExportRequest(fixture.ctx.OWNER, requestId);
    expect(exported.basis).toBe("IDENTITY_ONLY");
    expect(exported.subject.activityAuthored).toBe(0);
    expect(exported.limitations.length).toBeGreaterThan(0);
  });

  it("reports PERSONAL_DATA_HELD once the person has authored activity, and completes the request", async () => {
    await prisma.activityEvent.create({
      data: {
        institutionId: fixture.institutionId,
        actorId: fixture.ctx.VOLUNTEER.user.id,
        actorName: fixture.ctx.VOLUNTEER.user.displayName,
        action: "test.authored",
        entityType: "Test",
        summary: "Test activity authored by the subject.",
      },
    });

    const requestId = await approvedRequest("EXPORT", fixture.ctx.VOLUNTEER.user.id);
    const exported = await completeExportRequest(fixture.ctx.OWNER, requestId);
    expect(exported.basis).toBe("PERSONAL_DATA_HELD");
    expect(exported.subject.activityAuthored).toBe(1);
    expect(exported.subject.email).toBe(fixture.ctx.VOLUNTEER.user.email);

    const stored = await prisma.dataSubjectRequest.findUniqueOrThrow({ where: { id: requestId } });
    expect(stored.state).toBe("COMPLETED");
    expect(stored.completedAt).not.toBeNull();
  });

  it("refuses to run an export against an erasure request", async () => {
    const requestId = await approvedRequest("ERASURE", fixture.ctx.VOLUNTEER.user.id);
    await expect(completeExportRequest(fixture.ctx.OWNER, requestId)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("erasure redacts the person and preserves the accountability record", () => {
  async function seedSubjectActivity() {
    const event = await prisma.activityEvent.create({
      data: {
        institutionId: fixture.institutionId,
        actorId: fixture.ctx.VOLUNTEER.user.id,
        actorName: fixture.ctx.VOLUNTEER.user.displayName,
        action: "test.authored",
        entityType: "Test",
        summary: "Test activity authored by the subject.",
      },
    });
    const profile = await prisma.volunteerProfile.create({
      data: {
        institutionId: fixture.institutionId,
        userId: fixture.ctx.VOLUNTEER.user.id,
        fullName: "Volunteer Test Person",
        email: "volunteer-contact@example.test",
        phone: "08030000000",
        mentorshipNotes: "Prefers the sound desk.",
      },
    });
    return { event, profile };
  }

  it("keeps the rows, removes the identity, suspends the authority and audits the act", async () => {
    const { event, profile } = await seedSubjectActivity();
    const subjectEmail = fixture.ctx.VOLUNTEER.user.email;
    const subjectName = fixture.ctx.VOLUNTEER.user.displayName;
    const activityBefore = await activityCount(fixture.institutionId);

    const requestId = await approvedRequest("ERASURE", fixture.ctx.VOLUNTEER.user.id);
    const outcome = await executeErasure(fixture.ctx.OWNER, requestId);

    // The row survives: erasure is not deletion.
    const user = await prisma.user.findUniqueOrThrow({ where: { id: fixture.ctx.VOLUNTEER.user.id } });
    expect(user.displayName).toBe("Erased member");
    expect(user.email).not.toBe(subjectEmail);
    expect(user.email.endsWith("@erased.invalid")).toBe(true);
    expect(user.firebaseUid).not.toBe(fixture.ctx.VOLUNTEER.user.firebaseUid);

    // The audit chain survives, and the actor name is gone.
    const redactedEvent = await prisma.activityEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(redactedEvent.actorName).toBe("Erased member");
    expect(redactedEvent.action).toBe("test.authored");
    expect(await activityCount(fixture.institutionId)).toBeGreaterThan(activityBefore);

    // Contact data is gone from the volunteer record, and the profile is deactivated.
    const redactedProfile = await prisma.volunteerProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(redactedProfile.fullName).toBe("Erased member");
    expect(redactedProfile.email).toBeNull();
    expect(redactedProfile.phone).toBeNull();
    expect(redactedProfile.isActive).toBe(false);

    // Authority is removed with identity.
    const membership = await prisma.membership.findUniqueOrThrow({ where: { id: fixture.memberships.VOLUNTEER } });
    expect(membership.status).toBe("SUSPENDED");
    expect(outcome.membershipsSuspended).toBe(1);

    // The ledger names the exact rows, and records presence rather than values.
    const ledger = await getRedactionLedger(fixture.ctx.OWNER, requestId);
    expect(ledger).toHaveLength(3 + 1 + 4);
    expect(ledger.filter((entry) => entry.entityType === "User").map((entry) => entry.field).sort()).toEqual([
      "displayName",
      "email",
      "firebaseUid",
    ]);
    expect(ledger.every((entry) => entry.priorPresence === "PRESENT")).toBe(true);
    const ledgerText = JSON.stringify(ledger);
    expect(ledgerText).not.toContain(subjectEmail);
    expect(ledgerText).not.toContain(subjectName);
    expect(ledgerText).not.toContain("volunteer-contact@example.test");

    // The audit event for the erasure must not re-introduce what was erased.
    const erasureEvent = await prisma.activityEvent.findFirstOrThrow({
      where: { institutionId: fixture.institutionId, action: "data_protection.erasure_completed" },
    });
    const eventText = JSON.stringify(erasureEvent);
    expect(eventText).not.toContain(subjectEmail);
    expect(eventText).not.toContain(subjectName);
    expect(eventText).not.toContain("volunteer-contact@example.test");

    const stored = await prisma.dataSubjectRequest.findUniqueOrThrow({ where: { id: requestId } });
    expect(stored.state).toBe("COMPLETED");
  });

  it("is terminal: a completed erasure cannot be executed twice", async () => {
    await seedSubjectActivity();
    const requestId = await approvedRequest("ERASURE", fixture.ctx.VOLUNTEER.user.id);
    await executeErasure(fixture.ctx.OWNER, requestId);
    await expect(executeErasure(fixture.ctx.OWNER, requestId)).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses to erase the last active owner, because that would orphan accountability", async () => {
    const requestId = await approvedRequest("ERASURE", fixture.ctx.OWNER.user.id);
    await expect(executeErasure(fixture.ctx.ADMIN, requestId)).rejects.toBeInstanceOf(ConflictError);
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: fixture.ctx.OWNER.user.id } });
    expect(owner.displayName).not.toBe("Erased member");
  });

  it("refuses execution by a non-manager and against a request it does not own", async () => {
    const requestId = await approvedRequest("ERASURE", fixture.ctx.VOLUNTEER.user.id);
    await expect(executeErasure(fixture.ctx.DEPARTMENT_LEAD, requestId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(executeErasure(fixture.ctx.VIEWER, requestId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("treats a foreign institution's request as absent, not as forbidden", async () => {
    const foreign = await secondTenant();
    const requestId = await approvedRequest("ERASURE", fixture.ctx.VOLUNTEER.user.id);
    await expect(executeErasure(foreign.ctx, requestId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getRedactionLedger(foreign.ctx, requestId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("conceals one institution's requests and subjects from another", async () => {
    await openDataSubjectRequest(fixture.ctx.OWNER, {
      subjectUserId: fixture.ctx.VOLUNTEER.user.id,
      kind: "EXPORT",
    });
    const foreign = await secondTenant();
    const foreignOverview = await getDataProtectionOverview(foreign.ctx);
    expect(foreignOverview.requests).toHaveLength(0);
    expect(foreignOverview.redactionCount).toBe(0);
    const foreignSubjects = await listEligibleSubjects(foreign.ctx);
    expect(foreignSubjects.map((subject) => subject.userId)).toEqual([foreign.userId]);
  });
});
