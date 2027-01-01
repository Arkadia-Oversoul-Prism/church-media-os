
-- CreateEnum
CREATE TYPE "PostProductionStage" AS ENUM ('INGEST', 'EDIT', 'GRAPHICS', 'COLOR', 'AUDIO_MIX', 'FINISH', 'QUALITY_CHECK');

-- CreateEnum
CREATE TYPE "PostProductionRunState" AS ENUM ('OPEN', 'COMPLETE', 'ABANDONED');

-- CreateTable
CREATE TABLE "PostProductionRun" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "mediaAssetId" UUID NOT NULL,
    "state" "PostProductionRunState" NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "signedOffById" UUID,
    "signedOffAt" TIMESTAMP(3),
    "signedOffVersionNumber" INTEGER,
    "abandonedAt" TIMESTAMP(3),
    "abandonmentReason" TEXT,
    "createdById" UUID NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PostProductionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostProductionStageRecord" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "stage" "PostProductionStage" NOT NULL,
    "note" TEXT NOT NULL,
    "mediaVersionId" UUID,
    "versionNumber" INTEGER,
    "completedById" UUID NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostProductionStageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PostProductionRun_institutionId_state_idx" ON "PostProductionRun"("institutionId", "state");

-- CreateIndex
CREATE INDEX "PostProductionRun_mediaAssetId_idx" ON "PostProductionRun"("mediaAssetId");

-- CreateIndex
CREATE INDEX "PostProductionStageRecord_runId_stage_idx" ON "PostProductionStageRecord"("runId", "stage");

-- CreateIndex
CREATE INDEX "PostProductionStageRecord_institutionId_idx" ON "PostProductionStageRecord"("institutionId");

-- CreateIndex
CREATE INDEX "PostProductionStageRecord_mediaVersionId_idx" ON "PostProductionStageRecord"("mediaVersionId");

-- AddForeignKey
ALTER TABLE "PostProductionRun" ADD CONSTRAINT "PostProductionRun_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionRun" ADD CONSTRAINT "PostProductionRun_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionRun" ADD CONSTRAINT "PostProductionRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionRun" ADD CONSTRAINT "PostProductionRun_signedOffById_fkey" FOREIGN KEY ("signedOffById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionStageRecord" ADD CONSTRAINT "PostProductionStageRecord_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionStageRecord" ADD CONSTRAINT "PostProductionStageRecord_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PostProductionRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionStageRecord" ADD CONSTRAINT "PostProductionStageRecord_mediaVersionId_fkey" FOREIGN KEY ("mediaVersionId") REFERENCES "MediaVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostProductionStageRecord" ADD CONSTRAINT "PostProductionStageRecord_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

