-- CreateEnum
CREATE TYPE "DataSubjectRequestKind" AS ENUM ('EXPORT', 'ERASURE');

-- CreateEnum
CREATE TYPE "DataSubjectRequestState" AS ENUM ('RECEIVED', 'APPROVED', 'REFUSED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "RetentionClass" AS ENUM ('ACTIVITY_AUDIT', 'MEDIA_METADATA', 'PERSON_CONTACT', 'INCIDENT_REPORT');

-- CreateTable
CREATE TABLE "RetentionPolicy" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "retentionClass" "RetentionClass" NOT NULL,
    "retainDays" INTEGER NOT NULL,
    "basis" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetentionPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataSubjectRequest" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "subjectUserId" UUID NOT NULL,
    "kind" "DataSubjectRequestKind" NOT NULL,
    "state" "DataSubjectRequestState" NOT NULL DEFAULT 'RECEIVED',
    "reason" TEXT,
    "decisionNote" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataSubjectRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RedactionEntry" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "field" TEXT NOT NULL,
    "priorPresence" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RedactionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RetentionPolicy_institutionId_retentionClass_key" ON "RetentionPolicy"("institutionId", "retentionClass");

-- CreateIndex
CREATE INDEX "DataSubjectRequest_institutionId_state_idx" ON "DataSubjectRequest"("institutionId", "state");

-- CreateIndex
CREATE INDEX "DataSubjectRequest_subjectUserId_idx" ON "DataSubjectRequest"("subjectUserId");

-- CreateIndex
CREATE INDEX "RedactionEntry_requestId_idx" ON "RedactionEntry"("requestId");

-- CreateIndex
CREATE INDEX "RedactionEntry_institutionId_entityType_entityId_idx" ON "RedactionEntry"("institutionId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "RetentionPolicy" ADD CONSTRAINT "RetentionPolicy_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionPolicy" ADD CONSTRAINT "RetentionPolicy_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSubjectRequest" ADD CONSTRAINT "DataSubjectRequest_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSubjectRequest" ADD CONSTRAINT "DataSubjectRequest_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSubjectRequest" ADD CONSTRAINT "DataSubjectRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataSubjectRequest" ADD CONSTRAINT "DataSubjectRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RedactionEntry" ADD CONSTRAINT "RedactionEntry_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RedactionEntry" ADD CONSTRAINT "RedactionEntry_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DataSubjectRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
