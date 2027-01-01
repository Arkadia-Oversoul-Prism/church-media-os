import type {
  DataSubjectRequestKind,
  DataSubjectRequestState,
  Prisma,
  RetentionClass,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordActivity } from "@/lib/activity";
import type { AuthContext } from "@/lib/auth/context";
import { assertPermission, isManager } from "@/lib/auth/policy";
import { ConflictError, NotFoundError } from "@/lib/errors";
import {
  completeDataSubjectRequestSchema,
  dataSubjectDecisionSchema,
  dataSubjectRequestSchema,
  parseInput,
  retentionPolicySchema,
} from "@/lib/validation/schemas";

// ---------------------------------------------------------------------------
// Retention: a declared window, read against the oldest surviving record.
//
// An undeclared class is neither "kept forever" nor "overdue". Both of those
// are claims the institution never made, so an undeclared class reads
// UNDECLARED with a null verdict, and a record whose age cannot be resolved
// reads AGE_UNKNOWN rather than being scored as age zero.
// ---------------------------------------------------------------------------

export const RETENTION_CLASSES: readonly RetentionClass[] = [
  "ACTIVITY_AUDIT",
  "MEDIA_METADATA",
  "PERSON_CONTACT",
  "INCIDENT_REPORT",
] as const;

export type DeclaredPolicy = { retentionClass: RetentionClass; retainDays: number };

export type RetentionReading = {
  basis: "DECLARED" | "UNDECLARED";
  retainDays: number | null;
  dueForReview: boolean | null;
  reason: "NO_DECLARED_POLICY" | "DECLARED" | "AGE_UNKNOWN" | "WITHIN_RETENTION" | "PAST_RETENTION";
};

export type ObservedRetention = {
  retentionClass: RetentionClass;
  ageDays: number | null;
  recordCount: number;
};

export type RetentionRow = RetentionReading & {
  retentionClass: RetentionClass;
  recordCount: number;
};

export type RetentionSummary = {
  rows: RetentionRow[];
  /** Classes with no declared policy at all. */
  undeclaredCount: number;
  /** Classes whose oldest record is past the declared window. */
  dueForReviewCount: number;
  /** Declared classes whose oldest record's age could not be resolved. */
  ageUnknownCount: number;
  /** Classes that produced a non-null verdict. `0 due` and `0 assessed` differ. */
  assessedCount: number;
};

export function readRetention(
  policy: DeclaredPolicy | null | undefined,
  ageDays: number | null,
): RetentionReading {
  if (!policy) {
    return { basis: "UNDECLARED", retainDays: null, dueForReview: null, reason: "NO_DECLARED_POLICY" };
  }
  if (ageDays === null) {
    return { basis: "DECLARED", retainDays: policy.retainDays, dueForReview: null, reason: "AGE_UNKNOWN" };
  }
  const overdue = ageDays > policy.retainDays;
  return {
    basis: "DECLARED",
    retainDays: policy.retainDays,
    dueForReview: overdue,
    reason: overdue ? "PAST_RETENTION" : "WITHIN_RETENTION",
  };
}

export function summarizeRetention(
  policies: DeclaredPolicy[],
  observed: ObservedRetention[],
): RetentionSummary {
  const byClass = new Map(policies.map((policy) => [policy.retentionClass, policy]));
  const rows = RETENTION_CLASSES.map((retentionClass): RetentionRow => {
    const sample = observed.find((entry) => entry.retentionClass === retentionClass);
    const reading = readRetention(byClass.get(retentionClass), sample ? sample.ageDays : null);
    return { retentionClass, ...reading, recordCount: sample ? sample.recordCount : 0 };
  });
  return {
    rows,
    undeclaredCount: rows.filter((row) => row.basis === "UNDECLARED").length,
    dueForReviewCount: rows.filter((row) => row.dueForReview === true).length,
    ageUnknownCount: rows.filter((row) => row.reason === "AGE_UNKNOWN").length,
    assessedCount: rows.filter((row) => row.dueForReview !== null).length,
  };
}

const DAY_MS = 86_400_000;

export function ageInDays(createdAt: Date | null | undefined, now: Date = new Date()): number | null {
  if (!createdAt) return null;
  const elapsed = now.getTime() - createdAt.getTime();
  if (!Number.isFinite(elapsed)) return null;
  return Math.max(0, Math.floor(elapsed / DAY_MS));
}

// ---------------------------------------------------------------------------
// Erasure: redaction to a non-identifying tombstone, never a row deletion.
//
// This product's whole accountability model is append-only. Deleting the actor
// would break the audit chain, so erasure removes the person from the record
// while leaving the record. The ledger notes which field changed and whether it
// held a value: it never stores the value that was removed.
// ---------------------------------------------------------------------------

export const ERASURE = {
  displayName: "Erased member",
  activityActorName: "Erased member",
  emailDomain: "erased.invalid",
  redactedText: "[redacted]",
} as const;

export const ERASURE_FIELDS: Record<"User" | "ActivityEvent" | "VolunteerProfile", readonly string[]> = {
  User: ["firebaseUid", "email", "displayName"],
  ActivityEvent: ["actorName"],
  VolunteerProfile: ["fullName", "email", "phone", "mentorshipNotes"],
};

export type SubjectSnapshot = {
  userId: string;
  firebaseUid: string;
  email: string;
  displayName: string;
  activityEventIds: string[];
  volunteerProfiles: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    mentorshipNotes: string | null;
  }[];
};

export type PlannedRedaction = {
  entityType: "User" | "ActivityEvent" | "VolunteerProfile";
  entityId: string;
  field: string;
  priorPresence: "PRESENT" | "ALREADY_ABSENT";
};

function presenceOf(value: string | null | undefined): "PRESENT" | "ALREADY_ABSENT" {
  return value === null || value === undefined || value === "" ? "ALREADY_ABSENT" : "PRESENT";
}

export function planRedaction(snapshot: SubjectSnapshot): PlannedRedaction[] {
  const plan: PlannedRedaction[] = [
    { entityType: "User", entityId: snapshot.userId, field: "firebaseUid", priorPresence: presenceOf(snapshot.firebaseUid) },
    { entityType: "User", entityId: snapshot.userId, field: "email", priorPresence: presenceOf(snapshot.email) },
    { entityType: "User", entityId: snapshot.userId, field: "displayName", priorPresence: presenceOf(snapshot.displayName) },
  ];
  for (const eventId of snapshot.activityEventIds) {
    plan.push({ entityType: "ActivityEvent", entityId: eventId, field: "actorName", priorPresence: "PRESENT" });
  }
  for (const profile of snapshot.volunteerProfiles) {
    plan.push({ entityType: "VolunteerProfile", entityId: profile.id, field: "fullName", priorPresence: presenceOf(profile.fullName) });
    plan.push({ entityType: "VolunteerProfile", entityId: profile.id, field: "email", priorPresence: presenceOf(profile.email) });
    plan.push({ entityType: "VolunteerProfile", entityId: profile.id, field: "phone", priorPresence: presenceOf(profile.phone) });
    plan.push({
      entityType: "VolunteerProfile",
      entityId: profile.id,
      field: "mentorshipNotes",
      priorPresence: presenceOf(profile.mentorshipNotes),
    });
  }
  return plan;
}

export function tombstoneEmail(userId: string): string {
  return `erased+${userId}@${ERASURE.emailDomain}`;
}

export function tombstoneFirebaseUid(userId: string): string {
  return `erased:${userId}`;
}

// ---------------------------------------------------------------------------
// DB layer
// ---------------------------------------------------------------------------

export type DataSubjectRequestRow = {
  id: string;
  kind: DataSubjectRequestKind;
  state: DataSubjectRequestState;
  subject: { id: string; displayName: string; email: string };
  reason: string | null;
  decisionNote: string | null;
  decidedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
};

export type DataProtectionOverview = {
  retention: RetentionSummary;
  requests: DataSubjectRequestRow[];
  openRequestCount: number;
  redactionCount: number;
};

function requireManage(ctx: AuthContext): void {
  assertPermission(ctx.membership.role, "data.protection.manage");
}

async function findRequest(ctx: AuthContext, requestId: string) {
  const request = await prisma.dataSubjectRequest.findFirst({
    where: { id: requestId, institutionId: ctx.institution.id },
    include: { subject: { select: { id: true, displayName: true, email: true } } },
  });
  if (!request) throw new NotFoundError("Request not found.");
  return request;
}

async function findSubjectInTenant(ctx: AuthContext, userId: string) {
  const membership = await prisma.membership.findFirst({
    where: { userId, institutionId: ctx.institution.id },
    include: { user: true, role: true },
  });
  if (!membership) throw new NotFoundError("Member not found.");
  return membership;
}

export async function declareRetentionPolicy(ctx: AuthContext, input: unknown): Promise<DeclaredPolicy> {
  requireManage(ctx);
  const data = parseInput(retentionPolicySchema, input);
  const policy = await prisma.$transaction(async (tx) => {
    const saved = await tx.retentionPolicy.upsert({
      where: {
        institutionId_retentionClass: {
          institutionId: ctx.institution.id,
          retentionClass: data.retentionClass,
        },
      },
      create: {
        institutionId: ctx.institution.id,
        retentionClass: data.retentionClass,
        retainDays: data.retainDays,
        basis: data.basis,
        createdById: ctx.user.id,
      },
      update: { retainDays: data.retainDays, basis: data.basis },
    });
    await recordActivity(tx, ctx, {
      action: "data_protection.retention_declared",
      entityType: "RetentionPolicy",
      entityId: saved.id,
      summary: `Declared a ${data.retainDays}-day retention policy for ${data.retentionClass}.`,
      metadata: { retentionClass: data.retentionClass, retainDays: data.retainDays },
    });
    return saved;
  });
  return { retentionClass: policy.retentionClass, retainDays: policy.retainDays };
}

export async function getDataProtectionOverview(ctx: AuthContext): Promise<DataProtectionOverview> {
  assertPermission(ctx.membership.role, "data.protection.read");
  const institutionId = ctx.institution.id;

  const [policies, activity, media, volunteers, incidents, requests, redactionCount] = await Promise.all([
    prisma.retentionPolicy.findMany({ where: { institutionId }, orderBy: { retentionClass: "asc" } }),
    prisma.activityEvent.aggregate({ where: { institutionId }, _min: { createdAt: true }, _count: true }),
    prisma.mediaAsset.aggregate({ where: { institutionId }, _min: { createdAt: true }, _count: true }),
    prisma.volunteerProfile.aggregate({ where: { institutionId }, _min: { createdAt: true }, _count: true }),
    prisma.incident.aggregate({ where: { institutionId }, _min: { createdAt: true }, _count: true }),
    prisma.dataSubjectRequest.findMany({
      where: { institutionId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { subject: { select: { id: true, displayName: true, email: true } } },
    }),
    prisma.redactionEntry.count({ where: { institutionId } }),
  ]);

  const observed: ObservedRetention[] = [
    { retentionClass: "ACTIVITY_AUDIT", ageDays: ageInDays(activity._min.createdAt), recordCount: Number(activity._count) },
    { retentionClass: "MEDIA_METADATA", ageDays: ageInDays(media._min.createdAt), recordCount: Number(media._count) },
    { retentionClass: "PERSON_CONTACT", ageDays: ageInDays(volunteers._min.createdAt), recordCount: Number(volunteers._count) },
    { retentionClass: "INCIDENT_REPORT", ageDays: ageInDays(incidents._min.createdAt), recordCount: Number(incidents._count) },
  ];

  const openRequestCount = requests.filter((request) => request.state === "RECEIVED" || request.state === "APPROVED").length;

  return {
    retention: summarizeRetention(
      policies.map((policy) => ({ retentionClass: policy.retentionClass, retainDays: policy.retainDays })),
      observed,
    ),
    requests: requests.map((request) => ({
      id: request.id,
      kind: request.kind,
      state: request.state,
      subject: request.subject,
      reason: request.reason,
      decisionNote: request.decisionNote,
      decidedAt: request.decidedAt,
      completedAt: request.completedAt,
      createdAt: request.createdAt,
    })),
    openRequestCount,
    redactionCount,
  };
}

export async function openDataSubjectRequest(ctx: AuthContext, input: unknown) {
  const data = parseInput(dataSubjectRequestSchema, input);
  const selfService = data.kind === "EXPORT" && data.subjectUserId === ctx.user.id;
  if (!selfService && !isManager(ctx.membership.role)) {
    requireManage(ctx);
  }

  const membership = await findSubjectInTenant(ctx, data.subjectUserId);

  const existing = await prisma.dataSubjectRequest.findFirst({
    where: {
      institutionId: ctx.institution.id,
      subjectUserId: data.subjectUserId,
      kind: data.kind,
      state: { in: ["RECEIVED", "APPROVED"] },
    },
  });
  if (existing) throw new ConflictError("An open request of this kind already exists for this member.");

  return prisma.$transaction(async (tx) => {
    const request = await tx.dataSubjectRequest.create({
      data: {
        institutionId: ctx.institution.id,
        subjectUserId: membership.userId,
        kind: data.kind,
        reason: data.reason ?? null,
        createdById: ctx.user.id,
      },
      include: { subject: { select: { id: true, displayName: true, email: true } } },
    });
    await recordActivity(tx, ctx, {
      action: "data_protection.request_opened",
      entityType: "DataSubjectRequest",
      entityId: request.id,
      summary: `Opened a ${data.kind.toLowerCase()} request for a member.`,
      metadata: { kind: data.kind, selfService },
    });
    return request;
  });
}

export async function decideDataSubjectRequest(ctx: AuthContext, input: unknown) {
  requireManage(ctx);
  const data = parseInput(dataSubjectDecisionSchema, input);
  const request = await findRequest(ctx, data.requestId);
  if (request.state !== "RECEIVED") {
    throw new ConflictError(`This request is already ${request.state.toLowerCase()}.`);
  }

  const next: DataSubjectRequestState = data.decision === "APPROVE" ? "APPROVED" : "REFUSED";
  return prisma.$transaction(async (tx) => {
    const updated = await tx.dataSubjectRequest.update({
      where: { id: request.id },
      data: {
        state: next,
        decisionNote: data.note ?? null,
        decidedById: ctx.user.id,
        decidedAt: new Date(),
      },
    });
    await recordActivity(tx, ctx, {
      action: "data_protection.request_decided",
      entityType: "DataSubjectRequest",
      entityId: updated.id,
      summary: `Recorded a ${next.toLowerCase()} decision on a ${updated.kind.toLowerCase()} request.`,
      metadata: { kind: updated.kind, decision: next },
    });
    return updated;
  });
}

export type SubjectExport = {
  /** `IDENTITY_ONLY` means the export carries a name, an email and a membership and nothing else. */
  basis: "PERSONAL_DATA_HELD" | "IDENTITY_ONLY";
  generatedAt: string;
  subject: {
    userId: string;
    displayName: string;
    email: string;
    memberships: { institutionId: string; role: string; status: string }[];
    volunteerProfiles: {
      id: string;
      fullName: string;
      email: string | null;
      phone: string | null;
      mentorshipNotes: string | null;
    }[];
    activityAuthored: number;
  };
  limitations: string[];
};

const EXPORT_ACTIVITY_CAP = 200;

export async function completeExportRequest(ctx: AuthContext, requestId: string): Promise<SubjectExport> {
  const data = parseInput(completeDataSubjectRequestSchema, { requestId });
  requireManage(ctx);
  const request = await findRequest(ctx, data.requestId);
  if (request.kind !== "EXPORT") throw new ConflictError("Only an export request can be completed as an export.");
  if (request.state !== "APPROVED") throw new ConflictError("Approve the request before completing it.");

  const [user, memberships, profiles, activityAuthored] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: request.subjectUserId } }),
    prisma.membership.findMany({
      where: { userId: request.subjectUserId, institutionId: ctx.institution.id },
      include: { role: { select: { key: true } } },
    }),
    prisma.volunteerProfile.findMany({
      where: { userId: request.subjectUserId, institutionId: ctx.institution.id },
      select: { id: true, fullName: true, email: true, phone: true, mentorshipNotes: true },
    }),
    prisma.activityEvent.count({ where: { institutionId: ctx.institution.id, actorId: request.subjectUserId } }),
  ]);

  const held = profiles.length > 0 || activityAuthored > 0;

  const exportPayload: SubjectExport = {
    basis: held ? "PERSONAL_DATA_HELD" : "IDENTITY_ONLY",
    generatedAt: new Date().toISOString(),
    subject: {
      userId: user.id,
      displayName: user.displayName,
      email: user.email,
      memberships: memberships.map((membership) => ({
        institutionId: membership.institutionId,
        role: membership.role.key,
        status: membership.status,
      })),
      volunteerProfiles: profiles,
      activityAuthored,
    },
    limitations: [
      "This export covers the personal data this institution holds. It does not cover another institution's copy.",
      activityAuthored > EXPORT_ACTIVITY_CAP
        ? `Activity is reported as a count; the full history was not serialised here (cap ${EXPORT_ACTIVITY_CAP}).`
        : "Activity is reported as a count of events the person authored.",
      "Records that name the person inside free-text notes written by other people are not searched.",
    ],
  };

  await prisma.$transaction(async (tx) => {
    await tx.dataSubjectRequest.update({
      where: { id: request.id },
      data: { state: "COMPLETED", completedAt: new Date() },
    });
    await recordActivity(tx, ctx, {
      action: "data_protection.export_completed",
      entityType: "DataSubjectRequest",
      entityId: request.id,
      summary: `Completed an export request (${exportPayload.basis.toLowerCase().replaceAll("_", " ")}).`,
      metadata: { basis: exportPayload.basis },
    });
  });

  return exportPayload;
}

export type ErasureOutcome = {
  requestId: string;
  redactedFieldCount: number;
  membershipsSuspended: number;
  volunteerProfilesRedacted: number;
  activityRowsRedacted: number;
};

export async function executeErasure(ctx: AuthContext, requestId: string): Promise<ErasureOutcome> {
  const data = parseInput(completeDataSubjectRequestSchema, { requestId });
  requireManage(ctx);
  const request = await findRequest(ctx, data.requestId);
  if (request.kind !== "ERASURE") throw new ConflictError("Only an erasure request can be executed as an erasure.");
  if (request.state !== "APPROVED") throw new ConflictError("Approve the request before executing it.");

  const membership = await findSubjectInTenant(ctx, request.subjectUserId);

  // Erasing the last owner would leave the institution without an accountable person.
  if (membership.role.key === "OWNER") {
    const owners = await prisma.membership.count({
      where: { institutionId: ctx.institution.id, status: "ACTIVE", role: { key: "OWNER" } },
    });
    if (owners <= 1) {
      throw new ConflictError("The last active owner cannot be erased; appoint another owner first.");
    }
  }

  const [user, activityEvents, profiles] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: request.subjectUserId } }),
    prisma.activityEvent.findMany({
      where: { institutionId: ctx.institution.id, actorId: request.subjectUserId },
      select: { id: true },
    }),
    prisma.volunteerProfile.findMany({
      where: { userId: request.subjectUserId, institutionId: ctx.institution.id },
      select: { id: true, fullName: true, email: true, phone: true, mentorshipNotes: true },
    }),
  ]);

  const plan = planRedaction({
    userId: user.id,
    firebaseUid: user.firebaseUid,
    email: user.email,
    displayName: user.displayName,
    activityEventIds: activityEvents.map((event) => event.id),
    volunteerProfiles: profiles,
  });

  const outcome = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        firebaseUid: tombstoneFirebaseUid(user.id),
        email: tombstoneEmail(user.id),
        displayName: ERASURE.displayName,
      },
    });

    if (activityEvents.length > 0) {
      await tx.activityEvent.updateMany({
        where: { institutionId: ctx.institution.id, actorId: request.subjectUserId },
        data: { actorName: ERASURE.activityActorName },
      });
    }

    if (profiles.length > 0) {
      await tx.volunteerProfile.updateMany({
        where: { userId: request.subjectUserId, institutionId: ctx.institution.id },
        data: {
          fullName: ERASURE.displayName,
          email: null,
          phone: null,
          mentorshipNotes: ERASURE.redactedText,
          isActive: false,
        },
      });
    }

    const suspended = await tx.membership.updateMany({
      where: { userId: request.subjectUserId, institutionId: ctx.institution.id, status: "ACTIVE" },
      data: { status: "SUSPENDED" },
    });

    await tx.redactionEntry.createMany({
      data: plan.map((entry) => ({
        institutionId: ctx.institution.id,
        requestId: request.id,
        entityType: entry.entityType,
        entityId: entry.entityId,
        field: entry.field,
        priorPresence: entry.priorPresence,
      })) as Prisma.RedactionEntryCreateManyInput[],
    });

    await tx.dataSubjectRequest.update({
      where: { id: request.id },
      data: { state: "COMPLETED", completedAt: new Date() },
    });

    // The audit event records what happened, never the value that was removed.
    await recordActivity(tx, ctx, {
      action: "data_protection.erasure_completed",
      entityType: "DataSubjectRequest",
      entityId: request.id,
      summary: `Completed an erasure request: ${plan.length} fields redacted, ${suspended.count} membership(s) suspended.`,
      metadata: { redactedFields: plan.length, membershipsSuspended: suspended.count },
    });

    return {
      requestId: request.id,
      redactedFieldCount: plan.length,
      membershipsSuspended: suspended.count,
      volunteerProfilesRedacted: profiles.length,
      activityRowsRedacted: activityEvents.length,
    };
  });

  return outcome;
}

export async function getRedactionLedger(ctx: AuthContext, requestId: string) {
  assertPermission(ctx.membership.role, "data.protection.read");
  await findRequest(ctx, requestId);
  return prisma.redactionEntry.findMany({
    where: { institutionId: ctx.institution.id, requestId },
    orderBy: { createdAt: "asc" },
    select: { entityType: true, entityId: true, field: true, priorPresence: true, createdAt: true },
  });
}

export async function listEligibleSubjects(ctx: AuthContext) {
  requireManage(ctx);
  const memberships = await prisma.membership.findMany({
    where: { institutionId: ctx.institution.id },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { id: true, displayName: true, email: true } }, role: { select: { key: true } } },
    take: 200,
  });
  return memberships.map((membership) => ({
    userId: membership.user.id,
    displayName: membership.user.displayName,
    email: membership.user.email,
    role: membership.role.key,
    status: membership.status,
  }));
}

