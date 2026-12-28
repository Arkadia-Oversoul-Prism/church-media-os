-- CreateEnum
CREATE TYPE "EditorialChannel" AS ENUM ('WEBSITE', 'YOUTUBE', 'SOCIAL', 'NEWSLETTER', 'BROADCAST');

-- CreateEnum
CREATE TYPE "EditorialStatus" AS ENUM ('PLANNED', 'SCHEDULED', 'PUBLISHED', 'CANCELLED');

-- CreateTable
CREATE TABLE "EditorialEntry" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "departmentId" UUID,
    "serviceId" UUID,
    "mediaAssetId" UUID,
    "ownerMembershipId" UUID,
    "title" TEXT NOT NULL,
    "brief" TEXT,
    "channel" "EditorialChannel" NOT NULL,
    "status" "EditorialStatus" NOT NULL DEFAULT 'PLANNED',
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdById" UUID NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EditorialEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EditorialEntry_institutionId_scheduledFor_idx" ON "EditorialEntry"("institutionId", "scheduledFor");

-- CreateIndex
CREATE INDEX "EditorialEntry_institutionId_status_idx" ON "EditorialEntry"("institutionId", "status");

-- CreateIndex
CREATE INDEX "EditorialEntry_departmentId_idx" ON "EditorialEntry"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "EditorialEntry_institutionId_channel_scheduledFor_key" ON "EditorialEntry"("institutionId", "channel", "scheduledFor");

-- AddForeignKey
ALTER TABLE "EditorialEntry" ADD CONSTRAINT "EditorialEntry_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialEntry" ADD CONSTRAINT "EditorialEntry_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialEntry" ADD CONSTRAINT "EditorialEntry_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialEntry" ADD CONSTRAINT "EditorialEntry_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialEntry" ADD CONSTRAINT "EditorialEntry_ownerMembershipId_fkey" FOREIGN KEY ("ownerMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EditorialEntry" ADD CONSTRAINT "EditorialEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

