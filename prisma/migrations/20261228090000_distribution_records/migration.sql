-- CreateEnum
CREATE TYPE "DistributionDestinationStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "DistributionRecordState" AS ENUM ('RECORDED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('MANUAL', 'AUTOMATED');

-- CreateTable
CREATE TABLE "DistributionDestination" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "channel" "EditorialChannel" NOT NULL,
    "name" TEXT NOT NULL,
    "externalRef" TEXT,
    "status" "DistributionDestinationStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdById" UUID NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DistributionDestination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DistributionRecord" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "destinationId" UUID NOT NULL,
    "mediaAssetId" UUID NOT NULL,
    "mediaVersionId" UUID NOT NULL,
    "editorialEntryId" UUID,
    "deliveryMode" "DeliveryMode" NOT NULL,
    "state" "DistributionRecordState" NOT NULL DEFAULT 'RECORDED',
    "evidenceRef" TEXT,
    "note" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "withdrawalReason" TEXT,
    "recordedById" UUID NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DistributionRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DistributionDestination_institutionId_status_idx" ON "DistributionDestination"("institutionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DistributionDestination_institutionId_channel_name_key" ON "DistributionDestination"("institutionId", "channel", "name");

-- CreateIndex
CREATE INDEX "DistributionRecord_institutionId_state_idx" ON "DistributionRecord"("institutionId", "state");

-- CreateIndex
CREATE INDEX "DistributionRecord_institutionId_deliveredAt_idx" ON "DistributionRecord"("institutionId", "deliveredAt");

-- CreateIndex
CREATE INDEX "DistributionRecord_mediaAssetId_idx" ON "DistributionRecord"("mediaAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "DistributionRecord_destinationId_mediaVersionId_key" ON "DistributionRecord"("destinationId", "mediaVersionId");

-- AddForeignKey
ALTER TABLE "DistributionDestination" ADD CONSTRAINT "DistributionDestination_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionDestination" ADD CONSTRAINT "DistributionDestination_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionRecord" ADD CONSTRAINT "DistributionRecord_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionRecord" ADD CONSTRAINT "DistributionRecord_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "DistributionDestination"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionRecord" ADD CONSTRAINT "DistributionRecord_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionRecord" ADD CONSTRAINT "DistributionRecord_mediaVersionId_fkey" FOREIGN KEY ("mediaVersionId") REFERENCES "MediaVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionRecord" ADD CONSTRAINT "DistributionRecord_editorialEntryId_fkey" FOREIGN KEY ("editorialEntryId") REFERENCES "EditorialEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionRecord" ADD CONSTRAINT "DistributionRecord_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

