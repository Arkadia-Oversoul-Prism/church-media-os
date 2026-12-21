import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl, assertSafeDatabaseUrl } from "../src/lib/db/safety";

const databaseUrl = resolveDatabaseUrl();
assertSafeDatabaseUrl(databaseUrl);
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

async function main() {
  const institution = await prisma.institution.findUnique({
    where: { slug: "kingdom-life-christian-centre-demo" },
  });
  if (!institution || institution.name !== "Kingdom Life Christian Centre" || !institution.isDemo) {
    throw new Error("KLCC demo institution is missing or incorrectly configured.");
  }

  const counts = {
    services: await prisma.service.count({ where: { institutionId: institution.id } }),
    tasks: await prisma.productionTask.count({ where: { institutionId: institution.id } }),
    equipment: await prisma.equipment.count({ where: { institutionId: institution.id } }),
    volunteers: await prisma.volunteerProfile.count({ where: { institutionId: institution.id } }),
    skills: await prisma.volunteerSkill.count({ where: { institutionId: institution.id } }),
    training: await prisma.trainingRecord.count({ where: { institutionId: institution.id } }),
    assignments: await prisma.serviceAssignment.count({ where: { institutionId: institution.id } }),
    serviceEquipment: await prisma.serviceEquipment.count({ where: { institutionId: institution.id } }),
    media: await prisma.mediaAsset.count({ where: { institutionId: institution.id } }),
    archive: await prisma.archiveRecord.count({ where: { institutionId: institution.id } }),
    maintenance: await prisma.maintenanceRecord.count({ where: { institutionId: institution.id } }),
    incidents: await prisma.incident.count({ where: { institutionId: institution.id } }),
  };

  const minimums = {
    services: 12, tasks: 40, equipment: 35, volunteers: 24, skills: 46,
    training: 16, assignments: 24, serviceEquipment: 25, media: 30,
    archive: 25, maintenance: 13, incidents: 10,
  };
  for (const [key, minimum] of Object.entries(minimums)) {
    if (counts[key as keyof typeof counts] < minimum) {
      throw new Error(`KLCC seed incomplete: ${key} expected at least ${minimum}, got ${counts[key as keyof typeof counts]}.`);
    }
  }

  const crossTenant = await prisma.$queryRaw<Array<{ invalid: bigint }>>`
    SELECT
      (SELECT COUNT(*) FROM "ProductionTask" t JOIN "Service" s ON s.id = t."serviceId"
        WHERE t."institutionId" = ${institution.id}::uuid AND s."institutionId" <> ${institution.id}::uuid) +
      (SELECT COUNT(*) FROM "ProductionTask" t JOIN "VolunteerProfile" v ON v.id = t."assigneeVolunteerId"
        WHERE t."institutionId" = ${institution.id}::uuid AND v."institutionId" <> ${institution.id}::uuid) +
      (SELECT COUNT(*) FROM "ServiceAssignment" a JOIN "Service" s ON s.id = a."serviceId"
        WHERE a."institutionId" = ${institution.id}::uuid AND s."institutionId" <> ${institution.id}::uuid) +
      (SELECT COUNT(*) FROM "ServiceAssignment" a JOIN "VolunteerProfile" v ON v.id = a."volunteerId"
        WHERE a."institutionId" = ${institution.id}::uuid AND v."institutionId" <> ${institution.id}::uuid) +
      (SELECT COUNT(*) FROM "ServiceEquipment" se JOIN "Equipment" e ON e.id = se."equipmentId"
        WHERE se."institutionId" = ${institution.id}::uuid AND e."institutionId" <> ${institution.id}::uuid) +
      (SELECT COUNT(*) FROM "MediaAsset" m JOIN "Service" s ON s.id = m."serviceId"
        WHERE m."institutionId" = ${institution.id}::uuid AND s."institutionId" <> ${institution.id}::uuid) +
      (SELECT COUNT(*) FROM "ArchiveRecord" a JOIN "MediaAsset" m ON m.id = a."mediaAssetId"
        WHERE a."institutionId" = ${institution.id}::uuid AND m."institutionId" <> ${institution.id}::uuid) AS invalid
  `;
  if (Number(crossTenant[0]?.invalid ?? 0) !== 0) {
    throw new Error(`KLCC contains ${crossTenant[0].invalid.toString()} cross-tenant references.`);
  }

  console.log("[verify-demo-seed] KLCC tenant and linked records verified.");
  console.log(JSON.stringify({ institution: institution.name, institutionId: institution.id, counts }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
