import { z } from "zod";
import {
  ArchiveCategory,
  AssignmentStatus,
  Availability,
  BudgetState,
  CostCategory,
  CostProvenance,
  DataSubjectRequestKind,
  DeliveryMode,
  DistributionDestinationStatus,
  DistributionTransport,
  EditorialChannel,
  EquipmentCondition,
  ExperienceLevel,
  IncidentSeverity,
  IncidentStatus,
  MaintenanceStatus,
  MediaLifecycle,
  MediaType,
  MembershipStatus,
  ProjectDeliverableKind,
  ProjectDeliverableState,
  PostProductionStage,
  ProjectStatus,
  RetentionClass,
  RoleKey,
  ServiceStatus,
  TaskPriority,
  TaskStatus,
  TrainingStatus,
} from "@prisma/client";
import { AppError } from "@/lib/errors";
import { env } from "@/lib/env";

const text = (max: number) => z.string().trim().min(1, "This field is required.").max(max);

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
    z.string().max(max).optional(),
  );

const optionalEmail = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? value.trim().toLowerCase() : undefined),
  z.string().email("Enter a valid email address.").max(200).optional(),
);

const optionalUuid = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
  z.string().uuid("Choose a valid record.").optional(),
);

const requiredUuid = z.string().trim().uuid("Choose a valid record.");

const dateString = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");

const optionalDateString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
  dateString.optional(),
);

const timeString = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time.");

const optionalTimeString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
  timeString.optional(),
);

const optionalDateTimeString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid date and time.")
    .optional(),
);

const optionalNumber = (min: number, max: number) =>
  z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? undefined : Number(value)),
    z.number().min(min).max(max).optional(),
  );

const checkbox = z.preprocess((value) => value === "on" || value === "true" || value === true, z.boolean());

const tags = z.preprocess(
  (value) => {
    if (Array.isArray(value)) return value.map((entry) => String(entry).trim()).filter(Boolean);
    if (typeof value === "string") return value.split(",").map((entry) => entry.trim()).filter(Boolean);
    return [];
  },
  z.array(z.string().min(1).max(40)).max(20),
);

export function parseInput<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "form";
      fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
    }
    throw new AppError("Please check the highlighted fields.", {
      status: 422,
      code: "VALIDATION",
      fieldErrors,
    });
  }
  return result.data;
}

export const serviceInputSchema = z.object({
  title: text(160),
  description: optionalText(4000),
  date: dateString,
  time: timeString,
  durationMinutes: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? 120 : Number(value)),
    z.number().int().min(15, "Services must last at least 15 minutes.").max(720),
  ),
  venue: text(160),
  status: z.nativeEnum(ServiceStatus),
  departmentId: optionalUuid,
});

export const serviceNoteSchema = z.object({
  serviceId: requiredUuid,
  body: text(4000),
});

export const taskInputSchema = z.object({
  title: text(180),
  description: optionalText(4000),
  serviceId: optionalUuid,
  departmentId: optionalUuid,
  priority: z.nativeEnum(TaskPriority),
  status: z.nativeEnum(TaskStatus),
  dueDate: optionalDateString,
  dueTime: optionalTimeString,
  assigneeMembershipId: optionalUuid,
  assigneeVolunteerId: optionalUuid,
});

export const taskUpdateSchema = taskInputSchema.extend({ taskId: requiredUuid });

export const taskStatusSchema = z.object({
  taskId: requiredUuid,
  status: z.nativeEnum(TaskStatus),
  completionNotes: optionalText(2000),
});

export const taskNoteSchema = z.object({
  taskId: requiredUuid,
  body: text(2000),
});

export const equipmentInputSchema = z.object({
  assetTag: z
    .string()
    .trim()
    .min(2, "Give the equipment an identifier.")
    .max(32)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, "Use letters, numbers, dots, dashes or slashes only."),
  name: text(160),
  category: text(80),
  brand: optionalText(80),
  model: optionalText(80),
  serialNumber: optionalText(120),
  acquiredDate: optionalDateString,
  purchaseValue: optionalNumber(0, 100_000_000),
  condition: z.nativeEnum(EquipmentCondition),
  departmentId: optionalUuid,
  storageLocation: optionalText(160),
  notes: optionalText(2000),
});

export const equipmentUpdateSchema = equipmentInputSchema.extend({ equipmentId: requiredUuid });

export const checkoutSchema = z.object({
  equipmentId: requiredUuid,
  holderName: optionalText(120),
  holderContact: optionalText(120),
  dueDate: optionalDateString,
  serviceId: optionalUuid,
  conditionOut: z.preprocess(
    (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
    z.nativeEnum(EquipmentCondition).optional(),
  ),
  notes: optionalText(2000),
});

export const returnSchema = z.object({
  custodyId: requiredUuid,
  conditionIn: z.nativeEnum(EquipmentCondition),
  notes: optionalText(2000),
});

export const maintenanceSchema = z.object({
  equipmentId: requiredUuid,
  title: text(160),
  description: optionalText(2000),
  status: z.nativeEnum(MaintenanceStatus),
  performedDate: optionalDateString,
  performedBy: optionalText(120),
  cost: optionalNumber(0, 100_000_000),
});

export const incidentSchema = z.object({
  title: text(180),
  description: text(4000),
  severity: z.nativeEnum(IncidentSeverity),
  equipmentId: optionalUuid,
  serviceId: optionalUuid,
  occurredAt: optionalDateTimeString,
});

export const incidentResolveSchema = z.object({
  incidentId: requiredUuid,
  status: z.nativeEnum(IncidentStatus),
  resolutionNotes: optionalText(2000),
});

export const volunteerInputSchema = z.object({
  fullName: text(160),
  email: optionalEmail,
  phone: optionalText(40),
  departmentId: optionalUuid,
  experienceLevel: z.nativeEnum(ExperienceLevel),
  availability: z.nativeEnum(Availability),
  isActive: checkbox,
  joinedDate: optionalDateString,
  mentorshipNotes: optionalText(4000),
});

export const volunteerUpdateSchema = volunteerInputSchema.extend({ volunteerId: requiredUuid });

export const skillSchema = z.object({
  volunteerId: requiredUuid,
  name: text(80),
  level: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? 3 : Number(value)),
    z.number().int().min(1).max(5),
  ),
});

export const trainingSchema = z.object({
  volunteerId: requiredUuid,
  title: text(160),
  provider: optionalText(160),
  status: z.nativeEnum(TrainingStatus),
  completedDate: optionalDateString,
  notes: optionalText(2000),
});

export const assignmentSchema = z.object({
  serviceId: requiredUuid,
  volunteerId: requiredUuid,
  position: text(80),
  callTime: optionalDateTimeString,
  notes: optionalText(1000),
});

export const assignmentStatusSchema = z.object({
  assignmentId: requiredUuid,
  status: z.nativeEnum(AssignmentStatus),
});

export const mediaUploadSchema = z.object({
  title: text(160),
  mediaType: z.nativeEnum(MediaType),
  serviceId: optionalUuid,
  departmentId: optionalUuid,
  description: optionalText(4000),
  eventDate: optionalDateString,
  tags,
});

export const mediaMetaSchema = z.object({
  mediaAssetId: requiredUuid,
  title: text(160),
  description: optionalText(4000),
  serviceId: optionalUuid,
  eventDate: optionalDateString,
  tags,
});

export const mediaTransitionSchema = z.object({
  mediaAssetId: requiredUuid,
  to: z.nativeEnum(MediaLifecycle),
  rationale: optionalText(2000),
});

export const mediaVersionSchema = z.object({
  mediaAssetId: requiredUuid,
  note: optionalText(500),
});

export const editorialEntrySchema = z
  .object({
    title: text(160),
    brief: optionalText(2000),
    channel: z.nativeEnum(EditorialChannel),
    departmentId: optionalUuid,
    serviceId: optionalUuid,
    mediaAssetId: optionalUuid,
    ownerMembershipId: optionalUuid,
  })
  .strict();

export const editorialEntryUpdateSchema = editorialEntrySchema
  .extend({ entryId: requiredUuid })
  .strict();

export const editorialEntryIdSchema = z.object({ entryId: requiredUuid }).strict();

export const editorialScheduleSchema = z
  .object({ entryId: requiredUuid, date: dateString, time: timeString })
  .strict();

export const editorialCancelSchema = z
  .object({
    entryId: requiredUuid,
    reason: z
      .string()
      .trim()
      .min(10, "Give a reason of at least 10 characters so the decision is auditable.")
      .max(1000),
  })
  .strict();

export const distributionDestinationSchema = z
  .object({
    channel: z.nativeEnum(EditorialChannel),
    name: text(120),
    externalRef: optionalText(200),
    notes: optionalText(1000),
    transport: z.nativeEnum(DistributionTransport).optional(),
    endpointUrl: optionalText(2000),
    credentialRef: optionalText(120),
  })
  .strict()
  .superRefine((value, ctx) => {
    if ((value.transport ?? "MANUAL") !== "HTTP_WEBHOOK") return;
    if (!value.endpointUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endpointUrl"],
        message: "A webhook destination needs the URL this system posts a delivery to.",
      });
    } else {
      try {
        new URL(value.endpointUrl);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endpointUrl"],
          message: "Enter an absolute URL, for example https://publisher.example.org/deliveries.",
        });
      }
    }
    if (!value.credentialRef) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["credentialRef"],
        message:
          "A webhook destination needs the name of the environment variable holding its signing secret.",
      });
    }
  });

export const distributionDestinationIdSchema = z.object({ destinationId: requiredUuid }).strict();

export const distributionDestinationStatusSchema = z
  .object({ destinationId: requiredUuid, status: z.nativeEnum(DistributionDestinationStatus) })
  .strict();

export const distributionRecordSchema = z
  .object({
    destinationId: requiredUuid,
    mediaAssetId: requiredUuid,
    mediaVersionId: requiredUuid,
    editorialEntryId: optionalUuid,
    deliveryMode: z.nativeEnum(DeliveryMode),
    evidenceRef: optionalText(500),
    note: optionalText(1000),
  })
  .strict();

export const distributionDispatchSchema = z
  .object({
    destinationId: requiredUuid,
    mediaAssetId: requiredUuid,
    mediaVersionId: requiredUuid,
    editorialEntryId: optionalUuid,
    note: optionalText(1000),
  })
  .strict();

export const distributionWithdrawSchema = z
  .object({
    recordId: requiredUuid,
    reason: z
      .string()
      .trim()
      .min(10, "Give a reason of at least 10 characters so the withdrawal is auditable.")
      .max(1000),
  })
  .strict();

export const archiveInputSchema = z.object({
  title: text(160),
  description: optionalText(4000),
  category: z.nativeEnum(ArchiveCategory),
  recordDate: dateString,
  tags,
  referenceCode: optionalText(60),
  serviceId: optionalUuid,
  mediaAssetId: optionalUuid,
});

export const departmentInputSchema = z.object({
  name: text(80),
  description: optionalText(500),
});

export const departmentUpdateSchema = departmentInputSchema.extend({
  departmentId: requiredUuid,
  isActive: checkbox,
});

export const membershipInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  displayName: optionalText(120),
  roleKey: z.nativeEnum(RoleKey),
  departmentId: optionalUuid,
  title: optionalText(120),
});

export const membershipUpdateSchema = z.object({
  membershipId: requiredUuid,
  roleKey: z.nativeEnum(RoleKey),
  departmentId: optionalUuid,
  status: z.nativeEnum(MembershipStatus),
  title: optionalText(120),
});

export const profileSchema = z.object({
  displayName: text(120),
});

export const institutionSchema = z.object({
  name: text(160),
  location: text(160),
  country: text(80),
  departmentName: text(80),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as NGN."),
  timezone: text(64),
});

export const preferencesSchema = z.object({
  defaultVenue: text(160),
  defaultServiceDurationMinutes: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? 120 : Number(value)),
    z.number().int().min(15).max(720),
  ),
  defaultCallTimeMinutes: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? 60 : Number(value)),
    z.number().int().min(0).max(360),
  ),
  requireMediaApproval: checkbox,
});

export const bootstrapSchema = z.object({
  setupSecret: z.string().min(1, "Enter the institution setup secret."),
  name: text(160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, "Use lowercase letters, numbers and dashes."),
  location: text(160),
  country: text(80),
  departmentName: text(80),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as NGN."),
  timezone: text(64),
});

const ALLOWED_UPLOAD_PREFIXES = ["image/", "video/", "audio/"];
const ALLOWED_UPLOAD_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

export function isAllowedMimeType(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  return (
    ALLOWED_UPLOAD_PREFIXES.some((prefix) => normalized.startsWith(prefix)) || ALLOWED_UPLOAD_TYPES.has(normalized)
  );
}

export function requireUpload(file: File | null | undefined, label = "file"): File {
  if (!file || typeof file === "string" || file.size === 0) {
    throw new AppError(`Attach a ${label} to continue.`, {
      status: 422,
      code: "VALIDATION",
      fieldErrors: { file: [`Attach a ${label} to continue.`] },
    });
  }
  const maxBytes = env.maxUploadBytes();
  if (file.size > maxBytes) {
    throw new AppError(`The ${label} is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`, {
      status: 413,
      code: "FILE_TOO_LARGE",
      fieldErrors: { file: ["File is too large."] },
    });
  }
  if (!isAllowedMimeType(file.type)) {
    throw new AppError("That file type is not supported for media or archive records.", {
      status: 415,
      code: "UNSUPPORTED_MEDIA_TYPE",
      fieldErrors: { file: ["Unsupported file type."] },
    });
  }
  return file;
}

// --- Operational finance and costing (domain 12) ---------------------------

const moneyString = z
  .string()
  .trim()
  .min(1, "Enter an amount.")
  .max(20, "Enter a smaller amount.");

export const budgetSchema = z
  .object({
    name: text(120),
    departmentId: optionalUuid,
    periodStart: dateString,
    periodEnd: dateString,
    notes: optionalText(2000),
  })
  .strict();

export const budgetIdSchema = z.object({ budgetId: requiredUuid }).strict();

export const budgetLineSchema = z
  .object({
    budgetId: requiredUuid,
    category: z.nativeEnum(CostCategory),
    description: text(200),
    plannedAmount: moneyString,
    notes: optionalText(1000),
  })
  .strict();

export const costEntrySchema = z
  .object({
    budgetLineId: optionalUuid,
    category: z.nativeEnum(CostCategory).optional(),
    amount: moneyString,
    incurredOn: dateString,
    provenance: z.nativeEnum(CostProvenance),
    departmentId: optionalUuid,
    serviceId: optionalUuid,
    productionTaskId: optionalUuid,
    editorialEntryId: optionalUuid,
    vendor: optionalText(160),
    reference: optionalText(200),
    note: optionalText(2000),
  })
  .strict()
  .refine((value) => Boolean(value.budgetLineId ?? value.category), {
    message: "Choose a budget line, or a category for a cost that has no line.",
    path: ["category"],
  })
  .refine((value) => value.provenance !== CostProvenance.RECONSTRUCTED || Boolean(value.reference), {
    message: "Name the record this cost was reconstructed from.",
    path: ["reference"],
  });

export const costVoidSchema = z
  .object({
    entryId: requiredUuid,
    reason: z
      .string()
      .trim()
      .min(10, "Give a reason of at least 10 characters so the void is auditable.")
      .max(1000),
  })
  .strict();

export const budgetStateSchema = z
  .object({ budgetId: requiredUuid, state: z.nativeEnum(BudgetState) })
  .strict();

// ---------------------------------------------------------------------------
// Domain 13 - data protection
// ---------------------------------------------------------------------------

export const retentionPolicySchema = z
  .object({
    retentionClass: z.nativeEnum(RetentionClass),
    retainDays: z.coerce
      .number()
      .int("Use whole days.")
      .min(1, "Zero days would be a deletion policy; declare at least one day.")
      .max(3650, "Declare at most ten years."),
    basis: text(500),
  })
  .strict();

export const dataSubjectRequestSchema = z
  .object({
    subjectUserId: requiredUuid,
    kind: z.nativeEnum(DataSubjectRequestKind),
    reason: optionalText(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.kind === DataSubjectRequestKind.ERASURE && (value.reason ?? "").trim().length < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "An erasure request needs a recorded reason of at least 10 characters.",
      });
    }
  });

export const dataSubjectDecisionSchema = z
  .object({
    requestId: requiredUuid,
    decision: z.enum(["APPROVE", "REFUSE"]),
    note: optionalText(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === "REFUSE" && (value.note ?? "").trim().length < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["note"],
        message: "A refusal needs a recorded reason of at least 10 characters.",
      });
    }
  });

export const completeDataSubjectRequestSchema = z
  .object({ requestId: requiredUuid })
  .strict();

// --- Production projects and briefs (domain 3) -----------------------------

export const projectCreateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Enter a project code of at least 2 characters.")
      .max(24, "Use 24 characters or fewer.")
      .regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/, "Use letters, numbers and hyphens only."),
    title: text(160),
    summary: optionalText(2000),
    departmentId: optionalUuid,
    ownerMembershipId: optionalUuid,
    startsAt: optionalDateString,
    dueAt: optionalDateString,
  })
  .strict()
  .refine((value) => !value.startsAt || !value.dueAt || value.dueAt >= value.startsAt, {
    message: "The due date cannot be before the start date.",
    path: ["dueAt"],
  });

export const projectUpdateSchema = z
  .object({
    projectId: requiredUuid,
    title: text(160),
    summary: optionalText(2000),
    ownerMembershipId: optionalUuid,
    startsAt: optionalDateString,
    dueAt: optionalDateString,
  })
  .strict()
  .refine((value) => !value.startsAt || !value.dueAt || value.dueAt >= value.startsAt, {
    message: "The due date cannot be before the start date.",
    path: ["dueAt"],
  });

export const projectBriefSchema = z
  .object({
    projectId: requiredUuid,
    objective: text(1000),
    audience: text(400),
    keyMessage: text(400),
    constraints: optionalText(2000),
    references: optionalText(2000),
  })
  .strict();

export const projectDeliverableSchema = z
  .object({
    projectId: requiredUuid,
    kind: z.nativeEnum(ProjectDeliverableKind),
    title: text(160),
    quantity: z.preprocess(
      (value) => (value === "" || value === null || value === undefined ? 1 : Number(value)),
      z.number().int().min(1, "At least one.").max(1000),
    ),
    dueAt: optionalDateString,
  })
  .strict();

export const projectDeliverableTransitionSchema = z
  .object({
    deliverableId: requiredUuid,
    to: z.nativeEnum(ProjectDeliverableState),
    mediaAssetId: optionalUuid,
    deliveryNote: optionalText(1000),
  })
  .strict();

export const projectTransitionSchema = z
  .object({
    projectId: requiredUuid,
    to: z.nativeEnum(ProjectStatus),
    reason: optionalText(1000),
  })
  .strict();

// --- Post-production workflows (domain 8) ----------------------------------

export const postProductionStartSchema = z.object({ mediaAssetId: requiredUuid }).strict();

export const postProductionRecordSchema = z
  .object({
    runId: requiredUuid,
    stage: z.nativeEnum(PostProductionStage),
    note: text(2000),
  })
  .strict();

export const postProductionAbandonSchema = z
  .object({
    runId: requiredUuid,
    reason: text(2000),
  })
  .strict();

export const postProductionHandoffSchema = z.object({ runId: requiredUuid }).strict();
