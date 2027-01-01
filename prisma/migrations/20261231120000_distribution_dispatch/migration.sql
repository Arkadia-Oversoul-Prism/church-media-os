-- Publishing transport for distribution (directive deliverable 2, domain 10).
-- Additive only: two enums, three nullable/defaulted columns on an existing table,
-- and one new table. No existing column, row or constraint is altered or dropped.

-- CreateEnum
CREATE TYPE "DistributionTransport" AS ENUM ('MANUAL', 'HTTP_WEBHOOK');

-- CreateEnum
CREATE TYPE "DistributionDispatchState" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "DistributionDestination"
    ADD COLUMN "transport" "DistributionTransport" NOT NULL DEFAULT 'MANUAL',
    ADD COLUMN "endpointUrl" TEXT,
    ADD COLUMN "credentialRef" TEXT;

-- CreateTable
CREATE TABLE "DistributionDispatchAttempt" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "destinationId" UUID NOT NULL,
    "mediaAssetId" UUID NOT NULL,
    "mediaVersionId" UUID NOT NULL,
    "state" "DistributionDispatchState" NOT NULL DEFAULT 'PENDING',
    "transport" "DistributionTransport" NOT NULL,
    "endpointHost" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "httpStatus" INTEGER,
    "remoteRef" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "requestDigest" TEXT,
    "recordId" UUID,
    "requestedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "DistributionDispatchAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DistributionDispatchAttempt_institutionId_state_idx" ON "DistributionDispatchAttempt"("institutionId", "state");

-- CreateIndex
CREATE INDEX "DistributionDispatchAttempt_destinationId_mediaVersionId_idx" ON "DistributionDispatchAttempt"("destinationId", "mediaVersionId");

-- CreateIndex
CREATE INDEX "DistributionDispatchAttempt_mediaVersionId_idx" ON "DistributionDispatchAttempt"("mediaVersionId");

-- Single-flight authority: at most one in-flight or successful attempt per
-- (destination, version). A failed attempt does not block a later retry, and no
-- application-level check can substitute for this index under concurrency.
CREATE UNIQUE INDEX "DistributionDispatchAttempt_single_flight_key"
    ON "DistributionDispatchAttempt"("destinationId", "mediaVersionId")
    WHERE "state" <> 'FAILED';

-- AddForeignKey
ALTER TABLE "DistributionDispatchAttempt" ADD CONSTRAINT "DistributionDispatchAttempt_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionDispatchAttempt" ADD CONSTRAINT "DistributionDispatchAttempt_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "DistributionDestination"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionDispatchAttempt" ADD CONSTRAINT "DistributionDispatchAttempt_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionDispatchAttempt" ADD CONSTRAINT "DistributionDispatchAttempt_mediaVersionId_fkey" FOREIGN KEY ("mediaVersionId") REFERENCES "MediaVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionDispatchAttempt" ADD CONSTRAINT "DistributionDispatchAttempt_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionDispatchAttempt" ADD CONSTRAINT "DistributionDispatchAttempt_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "DistributionRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
