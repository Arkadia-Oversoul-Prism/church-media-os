import { describe, expect, it } from "vitest";
import {
  ERASURE,
  ageInDays,
  planRedaction,
  readRetention,
  summarizeRetention,
  tombstoneEmail,
  tombstoneFirebaseUid,
  type SubjectSnapshot,
} from "@/lib/domain/data-protection";
import {
  dataSubjectDecisionSchema,
  dataSubjectRequestSchema,
  retentionPolicySchema,
} from "@/lib/validation/schemas";

const DAY = 86_400_000;

function subject(overrides: Partial<SubjectSnapshot> = {}): SubjectSnapshot {
  return {
    userId: "11111111-1111-1111-1111-111111111111",
    firebaseUid: "firebase-abc",
    email: "person@example.test",
    displayName: "Test Person",
    activityEventIds: [],
    volunteerProfiles: [],
    ...overrides,
  };
}

describe("retention is a declared window, not an assumption", () => {
  it("reads an undeclared class as UNDECLARED with no verdict", () => {
    const reading = readRetention(undefined, 400);
    expect(reading.basis).toBe("UNDECLARED");
    expect(reading.retainDays).toBeNull();
    // Neither "retained forever" nor "overdue": both would be claims nobody made.
    expect(reading.dueForReview).toBeNull();
    expect(reading.reason).toBe("NO_DECLARED_POLICY");
  });

  it("reads a declared class inside its window as not due", () => {
    const reading = readRetention({ retentionClass: "ACTIVITY_AUDIT", retainDays: 365 }, 364);
    expect(reading).toMatchObject({ basis: "DECLARED", dueForReview: false, reason: "WITHIN_RETENTION" });
  });

  it("reads a declared class past its window as due, on the boundary day itself not due", () => {
    expect(readRetention({ retentionClass: "ACTIVITY_AUDIT", retainDays: 365 }, 365).dueForReview).toBe(false);
    expect(readRetention({ retentionClass: "ACTIVITY_AUDIT", retainDays: 365 }, 366)).toMatchObject({
      dueForReview: true,
      reason: "PAST_RETENTION",
    });
  });

  it("does not score an unresolvable record age as age zero", () => {
    const reading = readRetention({ retentionClass: "MEDIA_METADATA", retainDays: 30 }, null);
    expect(reading.dueForReview).toBeNull();
    expect(reading.reason).toBe("AGE_UNKNOWN");
    expect(reading.retainDays).toBe(30);
  });

  it("distinguishes nothing overdue from nothing assessed", () => {
    const summary = summarizeRetention([], [
      { retentionClass: "ACTIVITY_AUDIT", ageDays: 10, recordCount: 5 },
      { retentionClass: "MEDIA_METADATA", ageDays: null, recordCount: 0 },
      { retentionClass: "PERSON_CONTACT", ageDays: null, recordCount: 0 },
      { retentionClass: "INCIDENT_REPORT", ageDays: null, recordCount: 0 },
    ]);
    expect(summary.undeclaredCount).toBe(4);
    expect(summary.dueForReviewCount).toBe(0);
    expect(summary.assessedCount).toBe(0);

    const declared = summarizeRetention(
      [
        { retentionClass: "ACTIVITY_AUDIT", retainDays: 365 },
        { retentionClass: "MEDIA_METADATA", retainDays: 365 },
        { retentionClass: "PERSON_CONTACT", retainDays: 365 },
        { retentionClass: "INCIDENT_REPORT", retainDays: 365 },
      ],
      [
        { retentionClass: "ACTIVITY_AUDIT", ageDays: 10, recordCount: 5 },
        { retentionClass: "MEDIA_METADATA", ageDays: 20, recordCount: 2 },
        { retentionClass: "PERSON_CONTACT", ageDays: 30, recordCount: 1 },
        { retentionClass: "INCIDENT_REPORT", ageDays: 40, recordCount: 1 },
      ],
    );
    expect(declared.undeclaredCount).toBe(0);
    expect(declared.dueForReviewCount).toBe(0);
    expect(declared.assessedCount).toBe(4);
  });

  it("counts a declared class whose age is unknown separately from an overdue one", () => {
    const summary = summarizeRetention(
      [{ retentionClass: "MEDIA_METADATA", retainDays: 30 }],
      [{ retentionClass: "MEDIA_METADATA", ageDays: null, recordCount: 3 }],
    );
    expect(summary.dueForReviewCount).toBe(0);
    expect(summary.ageUnknownCount).toBe(1);
    expect(summary.assessedCount).toBe(0);
  });

  it("treats an absent timestamp as an unknown age, not as today", () => {
    expect(ageInDays(null)).toBeNull();
    expect(ageInDays(undefined)).toBeNull();
    expect(ageInDays(new Date(Date.now() - 3 * DAY))).toBe(3);
    expect(ageInDays(new Date(Date.now() + DAY))).toBe(0);
  });
});

describe("erasure is redaction to a tombstone, never a deletion", () => {
  it("records whether a field held a value, and never the value itself", () => {
    const plan = planRedaction(
      subject({
        volunteerProfiles: [
          { id: "22222222-2222-2222-2222-222222222222", fullName: "Test Person", email: null, phone: "080", mentorshipNotes: null },
        ],
      }),
    );

    const serialised = JSON.stringify(plan);
    expect(serialised).not.toContain("person@example.test");
    expect(serialised).not.toContain("Test Person");
    expect(serialised).not.toContain("080");

    const emailField = plan.find((entry) => entry.entityType === "User" && entry.field === "email");
    expect(emailField?.priorPresence).toBe("PRESENT");

    const phoneField = plan.find((entry) => entry.entityType === "VolunteerProfile" && entry.field === "phone");
    expect(phoneField?.priorPresence).toBe("PRESENT");

    const notesField = plan.find((entry) => entry.entityType === "VolunteerProfile" && entry.field === "mentorshipNotes");
    expect(notesField?.priorPresence).toBe("ALREADY_ABSENT");
  });

  it("plans one ledger row per redacted activity event, so the ledger names the exact rows", () => {
    const plan = planRedaction(
      subject({
        activityEventIds: [
          "33333333-3333-3333-3333-333333333333",
          "44444444-4444-4444-4444-444444444444",
        ],
      }),
    );
    const activity = plan.filter((entry) => entry.entityType === "ActivityEvent");
    expect(activity).toHaveLength(2);
    expect(activity.map((entry) => entry.field)).toEqual(["actorName", "actorName"]);
  });

  it("tombstones are non-identifying and unique per person", () => {
    const a = tombstoneEmail("11111111-1111-1111-1111-111111111111");
    const b = tombstoneEmail("22222222-2222-2222-2222-222222222222");
    expect(a).not.toBe(b);
    expect(a.endsWith(`@${ERASURE.emailDomain}`)).toBe(true);
    expect(tombstoneFirebaseUid("11111111-1111-1111-1111-111111111111")).not.toBe(
      tombstoneFirebaseUid("22222222-2222-2222-2222-222222222222"),
    );
  });
});

describe("the declared policy is validated, not trusted", () => {
  it("refuses a zero-day retention policy because that is a deletion policy", () => {
    const result = retentionPolicySchema.safeParse({
      retentionClass: "ACTIVITY_AUDIT",
      retainDays: 0,
      basis: "Statutory minimum",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a one-day policy and reads a form string as a number", () => {
    const result = retentionPolicySchema.safeParse({
      retentionClass: "MEDIA_METADATA",
      retainDays: "1",
      basis: "Statutory minimum",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.retainDays).toBe(1);
  });

  it("refuses an erasure request whose reason is too short", () => {
    const result = dataSubjectRequestSchema.safeParse({
      subjectUserId: "11111111-1111-1111-1111-111111111111",
      kind: "ERASURE",
      reason: "please",
    });
    expect(result.success).toBe(false);
  });

  it("accepts an export request with no reason, because a subject need not justify access", () => {
    const result = dataSubjectRequestSchema.safeParse({
      subjectUserId: "11111111-1111-1111-1111-111111111111",
      kind: "EXPORT",
    });
    expect(result.success).toBe(true);
  });

  it("refuses a refusal with no recorded reason", () => {
    const result = dataSubjectDecisionSchema.safeParse({
      requestId: "11111111-1111-1111-1111-111111111111",
      decision: "REFUSE",
    });
    expect(result.success).toBe(false);
  });

  it("accepts an approval with no note", () => {
    const result = dataSubjectDecisionSchema.safeParse({
      requestId: "11111111-1111-1111-1111-111111111111",
      decision: "APPROVE",
    });
    expect(result.success).toBe(true);
  });
});
