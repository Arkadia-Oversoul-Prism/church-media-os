-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('APPROVED', 'CHANGES_REQUESTED');

-- CreateTable
CREATE TABLE "MediaReview" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "mediaAssetId" UUID NOT NULL,
    "mediaVersionId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "reviewerId" UUID NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "rationale" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaReview_mediaAssetId_createdAt_idx" ON "MediaReview"("mediaAssetId", "createdAt");

-- CreateIndex
CREATE INDEX "MediaReview_institutionId_decision_idx" ON "MediaReview"("institutionId", "decision");

-- CreateIndex
CREATE INDEX "MediaReview_mediaVersionId_idx" ON "MediaReview"("mediaVersionId");

-- AddForeignKey
ALTER TABLE "MediaReview" ADD CONSTRAINT "MediaReview_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaReview" ADD CONSTRAINT "MediaReview_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaReview" ADD CONSTRAINT "MediaReview_mediaVersionId_fkey" FOREIGN KEY ("mediaVersionId") REFERENCES "MediaVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaReview" ADD CONSTRAINT "MediaReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
