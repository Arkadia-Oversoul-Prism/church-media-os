/**
 * Demonstration seed for Church Media OS.
 *
 * Safe to re-run: every record is upserted by a deterministic identifier, and
 * demonstration files are written to deterministic storage keys.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { assertSafeDatabaseUrl, resolveDatabaseUrl, UnsafeDatabaseError } from "../src/lib/db/safety";
import { getStorage } from "../src/lib/storage";

const databaseUrl = resolveDatabaseUrl();
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

const INSTITUTION_ID = "00000000-0000-4000-8000-000000000002";
const DEMO_SLUG = "kingdom-life-christian-centre-demo";

const id = (n: number) => `00000000-0000-4000-8000-${String(n + 10000).padStart(12, "0")}`;
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

const IDS = {
  roles: { OWNER: id(10), ADMIN: id(11), DEPARTMENT_LEAD: id(12), VOLUNTEER: id(13), VIEWER: id(14) },
  departments: { media: id(20), sound: id(21), livestream: id(22), photography: id(23) },
  users: { owner: id(30), admin: id(31), lead: id(32), volunteer: id(33), viewer: id(34) },
  memberships: { owner: id(40), admin: id(41), lead: id(42), volunteer: id(43), viewer: id(44) },
  volunteers: { samuel: id(50), mary: id(51), peter: id(52), deborah: id(53), joshua: id(54) },
  equipment: {
    cam1: id(60),
    cam2: id(61),
    audio: id(62),
    switcher: id(63),
    streamingPc: id(64),
    light: id(65),
    mic: id(66),
    editingPc: id(67),
    tripod: id(68),
  },
  services: { upcoming: id(70), past: id(71), midweek: id(72) },
  tasks: { confirmCameras: id(80), failover: id(81), lowerThirds: id(82), chargeMics: id(83), briefTeam: id(84) },
  pastTasks: { recap: id(85), archiveFootage: id(86), publishRecap: id(87) },
  midweekTask: { slides: id(88) },
  assignments: { a1: id(90), a2: id(91), a3: id(92), a4: id(93), a5: id(94) },
  pastAssignments: { p1: id(95), p2: id(96), p3: id(97) },
  serviceEquipment: { se1: id(100), se2: id(101), se3: id(102), se4: id(103), se5: id(104) },
  pastServiceEquipment: { pse1: id(105), pse2: id(106) },
  custody: { cam2Open: id(110), cam1Returned: id(111) },
  maintenance: { streamingPc: id(120), cam2: id(121), light: id(122) },
  incidents: { cam2: id(130), streamingPc: id(131) },
  media: { photo: id(140), recording: id(141), poster: id(142), inventory: id(143) },
  mediaVersions: { photo1: id(150), photo2: id(151), recording1: id(152), poster1: id(153), inventory1: id(154) },
  archive: { service: id(160), sermon: id(161), manual: id(162), decision: id(163) },
  notes: { service: id(170), task: id(171) },
  skills: { s1: id(180), s2: id(181), s3: id(182), s4: id(183), s5: id(184), s6: id(185), s7: id(186), s8: id(187) },
  training: { t1: id(190), t2: id(191), t3: id(192), t4: id(193) },
  activity: { a1: id(200), a2: id(201), a3: id(202), a4: id(203), a5: id(204), a6: id(205), a7: id(206), a8: id(207), a9: id(208), a10: id(209), a11: id(210), a12: id(211) },
};

function lagosDate(dateString: string, time: string): Date {
  return new Date(`${dateString}T${time}:00+01:00`);
}

function lagosToday(): { year: number; month: number; day: number; weekday: number } {
  const shifted = new Date(Date.now() + LAGOS_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

function dateString(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

function daysFromToday(offset: number): string {
  const today = lagosToday();
  return dateString(today.year, today.month, today.day + offset);
}

function nextSunday(): string {
  const today = lagosToday();
  const offset = (7 - today.weekday) % 7 || 7;
  return dateString(today.year, today.month, today.day + offset);
}

function nextWednesday(): string {
  const today = lagosToday();
  const offset = (3 - today.weekday + 7) % 7 || 7;
  return dateString(today.year, today.month, today.day + offset);
}

function svgPlaceholder(title: string, subtitle: string, accent = "#C6A15B"): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
  <rect width="1200" height="800" fill="#0B1220"/>
  <rect x="64" y="64" width="1072" height="672" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
  <text x="96" y="150" fill="${accent}" font-family="Georgia, serif" font-size="22" letter-spacing="6">CHURCH MEDIA OS · DEMONSTRATION</text>
  <text x="96" y="360" fill="#F7F3EA" font-family="Georgia, serif" font-size="64">${title}</text>
  <text x="96" y="430" fill="#C9C3B6" font-family="Helvetica, Arial, sans-serif" font-size="26">${subtitle}</text>
  <line x1="96" y1="500" x2="420" y2="500" stroke="${accent}" stroke-width="3"/>
</svg>`;
  return Buffer.from(svg, "utf8");
}

function textFile(lines: string[]): Buffer {
  return Buffer.from(lines.join("\n"), "utf8");
}

async function storeDemoFile(key: string, data: Buffer, contentType: string) {
  const storage = getStorage();
  if (!storage) return null;
  await storage.put({ key, data, contentType });
  const written = await storage.stat(key);
  if (!written) return null;
  return {
    key,
    checksum: createHash("sha256").update(data).digest("hex"),
    sizeBytes: data.length,
    mimeType: contentType,
  };
}

async function main() {
  const target = assertSafeDatabaseUrl(databaseUrl);
  console.log(`[seed] Target database: ${target.databaseName} on ${target.host} (${target.isLocal ? "local" : "remote"})`);

  const upcomingDate = nextSunday();
  const pastDate = daysFromToday(-14);
  const midweekDate = nextWednesday();

  const institution = await prisma.institution.upsert({
    where: { id: INSTITUTION_ID },
    update: {
      slug: DEMO_SLUG,
      name: "Kingdom Life Christian Centre",
      location: "Abuja, FCT",
      country: "Nigeria",
      departmentName: "Media",
      currency: "NGN",
      timezone: "Africa/Lagos",
      isDemo: true,
      settings: {
        defaultVenue: "Main Sanctuary",
        defaultServiceDurationMinutes: 120,
        defaultCallTimeMinutes: 60,
        requireMediaApproval: true,
      },
    },
    create: {
      id: INSTITUTION_ID,
      slug: DEMO_SLUG,
      name: "Kingdom Life Christian Centre",
      location: "Abuja, FCT",
      country: "Nigeria",
      departmentName: "Media",
      currency: "NGN",
      timezone: "Africa/Lagos",
      isDemo: true,
      setupCompleteAt: new Date(),
      settings: {
        defaultVenue: "Main Sanctuary",
        defaultServiceDurationMinutes: 120,
        defaultCallTimeMinutes: 60,
        requireMediaApproval: true,
      },
    },
  });

  const roleRows = [
    { key: "OWNER" as const, name: "Owner", description: "Full institutional control." },
    { key: "ADMIN" as const, name: "Administrator", description: "Operational and membership administration." },
    { key: "DEPARTMENT_LEAD" as const, name: "Department Lead", description: "Manages assigned department operations." },
    { key: "VOLUNTEER" as const, name: "Volunteer", description: "Views assignments and updates own progress." },
    { key: "VIEWER" as const, name: "Viewer", description: "Read-only access to permitted records." },
  ];
  for (const role of roleRows) {
    await prisma.role.upsert({
      where: { institutionId_key: { institutionId: institution.id, key: role.key } },
      update: { name: role.name, description: role.description },
      create: { id: IDS.roles[role.key], institutionId: institution.id, ...role },
    });
  }

  const departmentRows = [
    { key: "media" as const, name: "Media", slug: "media", description: "Overall media production and archives." },
    { key: "sound" as const, name: "Sound", slug: "sound", description: "Front of house and broadcast audio." },
    { key: "livestream" as const, name: "Livestream", slug: "livestream", description: "Online broadcast and streaming systems." },
    { key: "photography" as const, name: "Photography", slug: "photography", description: "Still photography and visual documentation." },
  ];
  for (const department of departmentRows) {
    const { key, ...fields } = department;
    await prisma.department.upsert({
      where: { institutionId_slug: { institutionId: institution.id, slug: fields.slug } },
      update: { name: fields.name, description: fields.description, isActive: true },
      create: { id: IDS.departments[key], institutionId: institution.id, ...fields },
    });
  }

  const userRows = [
    { key: "owner" as const, firebaseUid: "demo:klcc:owner", email: "owner@klcc-demo.churchmediaos.app", displayName: "Grace Adamu" },
    { key: "admin" as const, firebaseUid: "demo:klcc:admin", email: "admin@klcc-demo.churchmediaos.app", displayName: "Daniel Okoro" },
    { key: "lead" as const, firebaseUid: "demo:klcc:lead", email: "lead@klcc-demo.churchmediaos.app", displayName: "Ruth Yakubu" },
    { key: "volunteer" as const, firebaseUid: "demo:klcc:volunteer", email: "volunteer@klcc-demo.churchmediaos.app", displayName: "Samuel Bature" },
    { key: "viewer" as const, firebaseUid: "demo:klcc:viewer", email: "viewer@klcc-demo.churchmediaos.app", displayName: "Esther Danjuma" },
  ];
  for (const user of userRows) {
    await prisma.user.upsert({
      where: { firebaseUid: user.firebaseUid },
      update: { displayName: user.displayName, activeInstitutionId: institution.id },
      create: {
        id: IDS.users[user.key],
        firebaseUid: user.firebaseUid,
        email: user.email,
        displayName: user.displayName,
        activeInstitutionId: institution.id,
      },
    });
  }

  const membershipRows = [
    { key: "owner" as const, role: "OWNER" as const, departmentId: IDS.departments.media, title: "Media Director" },
    { key: "admin" as const, role: "ADMIN" as const, departmentId: IDS.departments.media, title: "Operations Administrator" },
    { key: "lead" as const, role: "DEPARTMENT_LEAD" as const, departmentId: IDS.departments.media, title: "Media Department Lead" },
    { key: "volunteer" as const, role: "VOLUNTEER" as const, departmentId: IDS.departments.media, title: "Camera Operator" },
    { key: "viewer" as const, role: "VIEWER" as const, departmentId: null, title: "Pastoral Observer" },
  ];
  for (const membership of membershipRows) {
    await prisma.membership.upsert({
      where: { institutionId_userId: { institutionId: institution.id, userId: IDS.users[membership.key] } },
      update: {
        roleId: IDS.roles[membership.role],
        departmentId: membership.departmentId,
        status: "ACTIVE",
        title: membership.title,
      },
      create: {
        id: IDS.memberships[membership.key],
        institutionId: institution.id,
        userId: IDS.users[membership.key],
        roleId: IDS.roles[membership.role],
        departmentId: membership.departmentId,
        status: "ACTIVE",
        title: membership.title,
      },
    });
  }

  const volunteerRows = [
    {
      key: "samuel" as const,
      fullName: "Samuel Bature",
      email: "volunteer@klcc-demo.churchmediaos.app",
      phone: "+234 803 000 0001",
      departmentId: IDS.departments.media,
      userId: IDS.users.volunteer,
      experienceLevel: "INTERMEDIATE" as const,
      availability: "WEEKLY" as const,
      mentorshipNotes: "Mentored by Ruth Yakubu. Ready to lead Camera 1 once livestream switching is signed off.",
    },
    {
      key: "mary" as const,
      fullName: "Mary Musa",
      email: "mary.musa@klcc-demo.churchmediaos.app",
      phone: "+234 803 000 0002",
      departmentId: IDS.departments.media,
      userId: null,
      experienceLevel: "EXPERIENCED" as const,
      availability: "WEEKLY" as const,
      mentorshipNotes: "Trains new camera operators on framing and focus.",
    },
    {
      key: "peter" as const,
      fullName: "Peter John",
      email: "peter.john@klcc-demo.churchmediaos.app",
      phone: "+234 803 000 0003",
      departmentId: IDS.departments.sound,
      userId: null,
      experienceLevel: "INTERMEDIATE" as const,
      availability: "WEEKLY" as const,
      mentorshipNotes: "Working toward independent front-of-house mixing.",
    },
    {
      key: "deborah" as const,
      fullName: "Deborah Ali",
      email: "deborah.ali@klcc-demo.churchmediaos.app",
      phone: "+234 803 000 0004",
      departmentId: IDS.departments.photography,
      userId: null,
      experienceLevel: "BEGINNER" as const,
      availability: "BIWEEKLY" as const,
      mentorshipNotes: "New to the team; paired with Mary Musa for two services.",
    },
    {
      key: "joshua" as const,
      fullName: "Joshua Iliya",
      email: "joshua.iliya@klcc-demo.churchmediaos.app",
      phone: "+234 803 000 0005",
      departmentId: IDS.departments.livestream,
      userId: null,
      experienceLevel: "LEAD" as const,
      availability: "WEEKLY" as const,
      mentorshipNotes: "Owns the livestream runbook and failover drills.",
    },
  ];
  for (const volunteer of volunteerRows) {
    await prisma.volunteerProfile.upsert({
      where: { id: IDS.volunteers[volunteer.key] },
      update: {
        fullName: volunteer.fullName,
        email: volunteer.email,
        phone: volunteer.phone,
        departmentId: volunteer.departmentId,
        userId: volunteer.userId,
        experienceLevel: volunteer.experienceLevel,
        availability: volunteer.availability,
        mentorshipNotes: volunteer.mentorshipNotes,
        isActive: true,
        isDemo: true,
      },
      create: {
        id: IDS.volunteers[volunteer.key],
        institutionId: institution.id,
        fullName: volunteer.fullName,
        email: volunteer.email,
        phone: volunteer.phone,
        departmentId: volunteer.departmentId,
        userId: volunteer.userId,
        experienceLevel: volunteer.experienceLevel,
        availability: volunteer.availability,
        mentorshipNotes: volunteer.mentorshipNotes,
        joinedAt: new Date(Date.now() - 200 * 86_400_000),
        isActive: true,
        isDemo: true,
      },
    });
  }

  const skillRows = [
    { id: IDS.skills.s1, volunteerId: IDS.volunteers.samuel, name: "Camera operation", level: 4 },
    { id: IDS.skills.s2, volunteerId: IDS.volunteers.samuel, name: "Livestream switching", level: 3 },
    { id: IDS.skills.s3, volunteerId: IDS.volunteers.mary, name: "Camera operation", level: 5 },
    { id: IDS.skills.s4, volunteerId: IDS.volunteers.mary, name: "Lighting", level: 4 },
    { id: IDS.skills.s5, volunteerId: IDS.volunteers.peter, name: "Audio mixing", level: 4 },
    { id: IDS.skills.s6, volunteerId: IDS.volunteers.deborah, name: "Photography", level: 2 },
    { id: IDS.skills.s7, volunteerId: IDS.volunteers.joshua, name: "Livestream switching", level: 5 },
    { id: IDS.skills.s8, volunteerId: IDS.volunteers.joshua, name: "OBS", level: 4 },
  ];
  for (const skill of skillRows) {
    await prisma.volunteerSkill.upsert({
      where: { volunteerId_name: { volunteerId: skill.volunteerId, name: skill.name } },
      update: { level: skill.level },
      create: { institutionId: institution.id, ...skill },
    });
  }

  const trainingRows = [
    {
      id: IDS.training.t1,
      volunteerId: IDS.volunteers.samuel,
      title: "Camera foundations",
      provider: "Internal mentorship",
      status: "COMPLETED" as const,
      completedAt: new Date(Date.now() - 30 * 86_400_000),
      notes: "Completed practical assessment on framing and focus.",
    },
    {
      id: IDS.training.t2,
      volunteerId: IDS.volunteers.deborah,
      title: "Photography basics",
      provider: "Internal mentorship",
      status: "IN_PROGRESS" as const,
      completedAt: null,
      notes: "Two shadowing sessions completed.",
    },
    {
      id: IDS.training.t3,
      volunteerId: IDS.volunteers.peter,
      title: "Digital console operation",
      provider: "Yamaha training video series",
      status: "IN_PROGRESS" as const,
      completedAt: null,
      notes: null,
    },
    {
      id: IDS.training.t4,
      volunteerId: IDS.volunteers.joshua,
      title: "Livestream failover drill",
      provider: "Internal drill",
      status: "COMPLETED" as const,
      completedAt: new Date(Date.now() - 60 * 86_400_000),
      notes: "Switched to backup encoder in under 40 seconds.",
    },
  ];
  for (const training of trainingRows) {
    await prisma.trainingRecord.upsert({
      where: { id: training.id },
      update: {
        title: training.title,
        provider: training.provider,
        status: training.status,
        completedAt: training.completedAt,
        notes: training.notes,
      },
      create: { institutionId: institution.id, ...training },
    });
  }

  const equipmentRows = [
    { key: "cam1", assetTag: "CAM-01", name: "Sony FX3 cinema camera", category: "Camera", brand: "Sony", model: "ILME-FX3", serialNumber: "SN-FX3-2201", condition: "GOOD" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.media, purchaseValue: "1850000.00" },
    { key: "cam2", assetTag: "CAM-02", name: "Canon EOS R6 camera", category: "Camera", brand: "Canon", model: "EOS R6", serialNumber: "SN-R6-1187", condition: "FAIR" as const, custodyStatus: "CHECKED_OUT" as const, departmentId: IDS.departments.media, purchaseValue: "1250000.00" },
    { key: "audio", assetTag: "AUD-01", name: "Yamaha MG16XU mixing console", category: "Audio", brand: "Yamaha", model: "MG16XU", serialNumber: "SN-MG16-4410", condition: "GOOD" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.sound, purchaseValue: "480000.00" },
    { key: "switcher", assetTag: "SW-01", name: "ATEM Mini Pro switcher", category: "Switcher", brand: "Blackmagic", model: "ATEM Mini Pro", serialNumber: "SN-ATEM-0921", condition: "GOOD" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.livestream, purchaseValue: "390000.00" },
    { key: "streamingPc", assetTag: "STR-01", name: "Livestream workstation", category: "Computer", brand: "HP", model: "EliteDesk 800", serialNumber: "SN-HP-3345", condition: "NEEDS_REPAIR" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.livestream, purchaseValue: "720000.00" },
    { key: "light", assetTag: "LGT-01", name: "Aputure 300D light", category: "Lighting", brand: "Aputure", model: "LS 300D II", serialNumber: "SN-300D-7731", condition: "GOOD" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.media, purchaseValue: "410000.00" },
    { key: "mic", assetTag: "MIC-01", name: "Wireless microphone kit", category: "Audio", brand: "Sennheiser", model: "EW 100 G4", serialNumber: "SN-EW100-2210", condition: "GOOD" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.sound, purchaseValue: "560000.00" },
    { key: "editingPc", assetTag: "PC-01", name: "Editing workstation", category: "Computer", brand: "Dell", model: "Precision 5820", serialNumber: "SN-DELL-1120", condition: "RETIRED" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.media, purchaseValue: "980000.00" },
    { key: "tripod", assetTag: "TRIPOD-01", name: "Manfrotto tripod", category: "Support", brand: "Manfrotto", model: "504X", serialNumber: "SN-MAN-5512", condition: "GOOD" as const, custodyStatus: "AVAILABLE" as const, departmentId: IDS.departments.media, purchaseValue: "210000.00" },
  ];
  for (const equipment of equipmentRows) {
    await prisma.equipment.upsert({
      where: { institutionId_assetTag: { institutionId: institution.id, assetTag: equipment.assetTag } },
      update: {
        name: equipment.name,
        category: equipment.category,
        brand: equipment.brand,
        model: equipment.model,
        serialNumber: equipment.serialNumber,
        condition: equipment.condition,
        custodyStatus: equipment.custodyStatus,
        departmentId: equipment.departmentId,
        purchaseValue: equipment.purchaseValue,
        isDemo: true,
      },
      create: {
        id: IDS.equipment[equipment.key as keyof typeof IDS.equipment],
        institutionId: institution.id,
        assetTag: equipment.assetTag,
        name: equipment.name,
        category: equipment.category,
        brand: equipment.brand,
        model: equipment.model,
        serialNumber: equipment.serialNumber,
        acquiredAt: new Date(Date.now() - 400 * 86_400_000),
        purchaseValue: equipment.purchaseValue,
        condition: equipment.condition,
        custodyStatus: equipment.custodyStatus,
        departmentId: equipment.departmentId,
        storageLocation: "Media store, cabinet B",
        isDemo: true,
      },
    });
  }

  const serviceRows = [
    {
      id: IDS.services.upcoming,
      title: "Sunday Celebration Service",
      description: "Weekly Sunday celebration with livestream. Media call time 08:00.",
      startsAt: lagosDate(upcomingDate, "09:00"),
      endsAt: lagosDate(upcomingDate, "11:00"),
      venue: "Main Sanctuary",
      status: "PREPARING" as const,
    },
    {
      id: IDS.services.past,
      title: "Sunday Celebration Service",
      description: "Completed Sunday service with full recording.",
      startsAt: lagosDate(pastDate, "09:00"),
      endsAt: lagosDate(pastDate, "11:00"),
      venue: "Main Sanctuary",
      status: "COMPLETED" as const,
    },
    {
      id: IDS.services.midweek,
      title: "Midweek Bible Study",
      description: "Midweek teaching; single-camera recording and audio feed.",
      startsAt: lagosDate(midweekDate, "18:00"),
      endsAt: lagosDate(midweekDate, "19:30"),
      venue: "Fellowship Hall",
      status: "PLANNED" as const,
    },
  ];
  for (const service of serviceRows) {
    await prisma.service.upsert({
      where: { id: service.id },
      update: {
        title: service.title,
        description: service.description,
        startsAt: service.startsAt,
        endsAt: service.endsAt,
        venue: service.venue,
        status: service.status,
        departmentId: IDS.departments.media,
        createdById: IDS.users.owner,
        isDemo: true,
      },
      create: {
        ...service,
        institutionId: institution.id,
        departmentId: IDS.departments.media,
        createdById: IDS.users.owner,
        isDemo: true,
      },
    });
  }

  const taskRows = [
    {
      id: IDS.tasks.confirmCameras,
      title: "Confirm camera operators and positions",
      description: "Two cameras: wide centre and stage-left. Confirm both operators.",
      status: "IN_PROGRESS" as const,
      priority: "HIGH" as const,
      dueAt: lagosDate(daysFromToday(2), "18:00"),
      assigneeVolunteerId: IDS.volunteers.samuel,
      departmentId: IDS.departments.media,
      serviceId: IDS.services.upcoming,
    },
    {
      id: IDS.tasks.failover,
      title: "Test livestream failover to backup encoder",
      description: "Run the failover drill and record switch-over time.",
      status: "TODO" as const,
      priority: "URGENT" as const,
      dueAt: lagosDate(daysFromToday(1), "17:00"),
      assigneeMembershipId: IDS.memberships.lead,
      departmentId: IDS.departments.livestream,
      serviceId: IDS.services.upcoming,
    },
    {
      id: IDS.tasks.lowerThirds,
      title: "Prepare lower-thirds and sermon slides",
      description: "Waiting on the sermon outline from the pastor.",
      status: "BLOCKED" as const,
      priority: "NORMAL" as const,
      dueAt: lagosDate(daysFromToday(1), "20:00"),
      assigneeVolunteerId: IDS.volunteers.deborah,
      departmentId: IDS.departments.media,
      serviceId: IDS.services.upcoming,
    },
    {
      id: IDS.tasks.chargeMics,
      title: "Charge all wireless microphones",
      description: "Four handheld packs and two lavalieres.",
      status: "COMPLETED" as const,
      priority: "NORMAL" as const,
      dueAt: lagosDate(daysFromToday(2), "12:00"),
      assigneeVolunteerId: IDS.volunteers.peter,
      departmentId: IDS.departments.sound,
      serviceId: IDS.services.upcoming,
      completionNotes: "All four packs charged, labelled and returned to the media store.",
      completedAt: new Date(Date.now() - 6 * 3_600_000),
    },
    {
      id: IDS.tasks.briefTeam,
      title: "Brief the volunteer team",
      description: "Walk through the run sheet and assign positions.",
      status: "TODO" as const,
      priority: "NORMAL" as const,
      dueAt: lagosDate(daysFromToday(3), "08:00"),
      assigneeMembershipId: IDS.memberships.lead,
      departmentId: IDS.departments.media,
      serviceId: IDS.services.upcoming,
    },
    {
      id: IDS.pastTasks.recap,
      title: "Publish service recap",
      status: "COMPLETED" as const,
      priority: "NORMAL" as const,
      dueAt: lagosDate(pastDate, "16:00"),
      assigneeMembershipId: IDS.memberships.admin,
      departmentId: IDS.departments.media,
      serviceId: IDS.services.past,
      completionNotes: "Recap published to the church social channels.",
      completedAt: lagosDate(pastDate, "15:20"),
    },
    {
      id: IDS.pastTasks.archiveFootage,
      title: "Archive service footage",
      status: "COMPLETED" as const,
      priority: "NORMAL" as const,
      dueAt: lagosDate(pastDate, "18:00"),
      assigneeVolunteerId: IDS.volunteers.joshua,
      departmentId: IDS.departments.livestream,
      serviceId: IDS.services.past,
      completionNotes: "Footage copied to the archive drive and checksum verified.",
      completedAt: lagosDate(pastDate, "17:10"),
    },
    {
      id: IDS.pastTasks.publishRecap,
      title: "Publish sermon recording",
      status: "COMPLETED" as const,
      priority: "HIGH" as const,
      dueAt: lagosDate(pastDate, "20:00"),
      assigneeMembershipId: IDS.memberships.lead,
      departmentId: IDS.departments.media,
      serviceId: IDS.services.past,
      completionNotes: "Recording approved and published.",
      completedAt: lagosDate(pastDate, "19:05"),
    },
    {
      id: IDS.midweekTask.slides,
      title: "Load study slides for midweek",
      status: "TODO" as const,
      priority: "NORMAL" as const,
      dueAt: lagosDate(midweekDate, "17:00"),
      assigneeMembershipId: IDS.memberships.admin,
      departmentId: IDS.departments.media,
      serviceId: IDS.services.midweek,
    },
  ];
  for (const task of taskRows) {
    await prisma.productionTask.upsert({
      where: { id: task.id },
      update: { ...task, createdById: IDS.users.owner, isDemo: true },
      create: { institutionId: institution.id, createdById: IDS.users.owner, isDemo: true, ...task },
    });
  }

  const assignmentRows = [
    { id: IDS.assignments.a1, serviceId: IDS.services.upcoming, volunteerId: IDS.volunteers.samuel, position: "Camera 1", callTime: lagosDate(upcomingDate, "08:00"), status: "CONFIRMED" as const },
    { id: IDS.assignments.a2, serviceId: IDS.services.upcoming, volunteerId: IDS.volunteers.mary, position: "Camera 2", callTime: lagosDate(upcomingDate, "08:00"), status: "ASSIGNED" as const },
    { id: IDS.assignments.a3, serviceId: IDS.services.upcoming, volunteerId: IDS.volunteers.peter, position: "Front of house audio", callTime: lagosDate(upcomingDate, "07:30"), status: "CONFIRMED" as const },
    { id: IDS.assignments.a4, serviceId: IDS.services.upcoming, volunteerId: IDS.volunteers.joshua, position: "Livestream operator", callTime: lagosDate(upcomingDate, "07:30"), status: "CONFIRMED" as const },
    { id: IDS.assignments.a5, serviceId: IDS.services.upcoming, volunteerId: IDS.volunteers.deborah, position: "Photography", callTime: lagosDate(upcomingDate, "08:30"), status: "ASSIGNED" as const },
    { id: IDS.pastAssignments.p1, serviceId: IDS.services.past, volunteerId: IDS.volunteers.samuel, position: "Camera 1", callTime: lagosDate(pastDate, "08:00"), status: "COMPLETED" as const },
    { id: IDS.pastAssignments.p2, serviceId: IDS.services.past, volunteerId: IDS.volunteers.mary, position: "Camera 2", callTime: lagosDate(pastDate, "08:00"), status: "COMPLETED" as const },
    { id: IDS.pastAssignments.p3, serviceId: IDS.services.past, volunteerId: IDS.volunteers.joshua, position: "Livestream operator", callTime: lagosDate(pastDate, "07:30"), status: "COMPLETED" as const },
  ];
  for (const assignment of assignmentRows) {
    await prisma.serviceAssignment.upsert({
      where: {
        serviceId_volunteerId_position: {
          serviceId: assignment.serviceId,
          volunteerId: assignment.volunteerId,
          position: assignment.position,
        },
      },
      update: { callTime: assignment.callTime, status: assignment.status },
      create: { institutionId: institution.id, ...assignment },
    });
  }

  const serviceEquipmentRows = [
    { id: IDS.serviceEquipment.se1, serviceId: IDS.services.upcoming, equipmentId: IDS.equipment.cam1, note: "Wide centre camera" },
    { id: IDS.serviceEquipment.se2, serviceId: IDS.services.upcoming, equipmentId: IDS.equipment.cam2, note: "Stage-left camera" },
    { id: IDS.serviceEquipment.se3, serviceId: IDS.services.upcoming, equipmentId: IDS.equipment.audio, note: "Front of house mix" },
    { id: IDS.serviceEquipment.se4, serviceId: IDS.services.upcoming, equipmentId: IDS.equipment.switcher, note: "Livestream switching" },
    { id: IDS.serviceEquipment.se5, serviceId: IDS.services.upcoming, equipmentId: IDS.equipment.mic, note: "Pulpit and handhelds" },
    { id: IDS.pastServiceEquipment.pse1, serviceId: IDS.services.past, equipmentId: IDS.equipment.cam1, note: null },
    { id: IDS.pastServiceEquipment.pse2, serviceId: IDS.services.past, equipmentId: IDS.equipment.audio, note: null },
  ];
  for (const allocation of serviceEquipmentRows) {
    await prisma.serviceEquipment.upsert({
      where: { serviceId_equipmentId: { serviceId: allocation.serviceId, equipmentId: allocation.equipmentId } },
      update: { note: allocation.note },
      create: { institutionId: institution.id, ...allocation },
    });
  }

  await prisma.equipmentCustody.upsert({
    where: { id: IDS.custody.cam2Open },
    update: {
      holderName: "Ruth Yakubu",
      holderContact: "+234 803 000 0006",
      serviceId: IDS.services.upcoming,
      dueAt: lagosDate(upcomingDate, "18:00"),
      returnedAt: null,
      returnedToId: null,
      conditionOut: "FAIR",
      notes: "Checked out for the upcoming Sunday service.",
    },
    create: {
      id: IDS.custody.cam2Open,
      institutionId: institution.id,
      equipmentId: IDS.equipment.cam2,
      checkedOutById: IDS.users.lead,
      holderName: "Ruth Yakubu",
      holderContact: "+234 803 000 0006",
      serviceId: IDS.services.upcoming,
      checkedOutAt: new Date(Date.now() - 2 * 86_400_000),
      dueAt: lagosDate(upcomingDate, "18:00"),
      conditionOut: "FAIR",
      notes: "Checked out for the upcoming Sunday service.",
    },
  });

  await prisma.equipmentCustody.upsert({
    where: { id: IDS.custody.cam1Returned },
    update: {},
    create: {
      id: IDS.custody.cam1Returned,
      institutionId: institution.id,
      equipmentId: IDS.equipment.cam1,
      checkedOutById: IDS.users.admin,
      holderName: "Samuel Bature",
      holderContact: "+234 803 000 0001",
      serviceId: IDS.services.past,
      checkedOutAt: new Date(Date.now() - 20 * 86_400_000),
      dueAt: new Date(Date.now() - 15 * 86_400_000),
      returnedAt: new Date(Date.now() - 18 * 86_400_000),
      returnedToId: IDS.users.admin,
      conditionOut: "GOOD",
      conditionIn: "GOOD",
      notes: "Returned after the completed Sunday service.",
    },
  });

  const maintenanceRows = [
    {
      id: IDS.maintenance.streamingPc,
      equipmentId: IDS.equipment.streamingPc,
      title: "Power supply replacement",
      description: "Intermittent shutdowns during livestream; power supply unit ordered.",
      status: "IN_PROGRESS" as const,
      performedAt: new Date(Date.now() - 3 * 86_400_000),
      performedBy: "Zaria Tech Services",
      cost: "45000.00",
    },
    {
      id: IDS.maintenance.cam2,
      equipmentId: IDS.equipment.cam2,
      title: "Sensor cleaning",
      description: "Routine sensor clean before the service season.",
      status: "COMPLETED" as const,
      performedAt: new Date(Date.now() - 40 * 86_400_000),
      performedBy: "Media department",
      cost: "15000.00",
    },
    {
      id: IDS.maintenance.light,
      equipmentId: IDS.equipment.light,
      title: "Firmware update",
      description: "Apply the latest Aputure firmware.",
      status: "SCHEDULED" as const,
      performedAt: null,
      performedBy: null,
      cost: null,
    },
  ];
  for (const record of maintenanceRows) {
    await prisma.maintenanceRecord.upsert({
      where: { id: record.id },
      update: { ...record, createdById: IDS.users.admin },
      create: { institutionId: institution.id, createdById: IDS.users.admin, ...record },
    });
  }

  await prisma.incident.upsert({
    where: { id: IDS.incidents.cam2 },
    update: {
      title: "Camera 2 overheated during second service",
      description: "The stage-left camera shut down for several minutes during the second service. It restarted after cooling.",
      severity: "HIGH",
      status: "INVESTIGATING",
      occurredAt: lagosDate(pastDate, "10:20"),
      serviceId: IDS.services.past,
      equipmentId: IDS.equipment.cam2,
      reportedById: IDS.users.admin,
    },
    create: {
      id: IDS.incidents.cam2,
      institutionId: institution.id,
      equipmentId: IDS.equipment.cam2,
      serviceId: IDS.services.past,
      title: "Camera 2 overheated during second service",
      description: "The stage-left camera shut down for several minutes during the second service. It restarted after cooling.",
      severity: "HIGH",
      status: "INVESTIGATING",
      occurredAt: lagosDate(pastDate, "10:20"),
      reportedById: IDS.users.admin,
      isDemo: true,
    },
  });

  await prisma.incident.upsert({
    where: { id: IDS.incidents.streamingPc },
    update: {
      title: "Livestream workstation shut down mid-service",
      description: "The workstation powered off during the sermon. Stream was restored on the backup encoder.",
      severity: "MEDIUM",
      status: "RESOLVED",
      occurredAt: lagosDate(pastDate, "10:05"),
      serviceId: IDS.services.past,
      equipmentId: IDS.equipment.streamingPc,
      reportedById: IDS.users.lead,
      resolvedAt: new Date(Date.now() - 5 * 86_400_000),
      resolutionNotes: "Power supply replacement scheduled; failover drill completed successfully.",
    },
    create: {
      id: IDS.incidents.streamingPc,
      institutionId: institution.id,
      equipmentId: IDS.equipment.streamingPc,
      serviceId: IDS.services.past,
      title: "Livestream workstation shut down mid-service",
      description: "The workstation powered off during the sermon. Stream was restored on the backup encoder.",
      severity: "MEDIUM",
      status: "RESOLVED",
      occurredAt: lagosDate(pastDate, "10:05"),
      reportedById: IDS.users.lead,
      resolvedAt: new Date(Date.now() - 5 * 86_400_000),
      resolutionNotes: "Power supply replacement scheduled; failover drill completed successfully.",
      isDemo: true,
    },
  });

  await prisma.serviceNote.upsert({
    where: { id: IDS.notes.service },
    update: { body: "Sound check at 08:15. Livestream rehearsal directly after sound check." },
    create: {
      id: IDS.notes.service,
      institutionId: institution.id,
      serviceId: IDS.services.upcoming,
      authorId: IDS.users.lead,
      body: "Sound check at 08:15. Livestream rehearsal directly after sound check.",
    },
  });

  await prisma.taskNote.upsert({
    where: { id: IDS.notes.task },
    update: { body: "Mary confirmed as Camera 2 operator; Deborah will shadow her." },
    create: {
      id: IDS.notes.task,
      institutionId: institution.id,
      taskId: IDS.tasks.confirmCameras,
      authorId: IDS.users.lead,
      body: "Mary confirmed as Camera 2 operator; Deborah will shadow her.",
    },
  });

  const mediaRows = [
    {
      key: "photo" as const,
      title: "Sunday worship — wide shot",
      mediaType: "PHOTO" as const,
      serviceId: IDS.services.past,
      departmentId: IDS.departments.photography,
      description: "Wide shot of the congregation during worship.",
      eventDate: lagosDate(pastDate, "09:30"),
      lifecycle: "APPROVED" as const,
      publishingStatus: "UNPUBLISHED" as const,
      tags: ["worship", "sunday", "congregation"],
      uploadedById: IDS.users.volunteer,
      approvedById: IDS.users.lead,
      approvedAt: new Date(Date.now() - 10 * 86_400_000),
      filename: "sunday-worship-wide.svg",
      mimeType: "image/svg+xml",
      content: svgPlaceholder("Sunday worship — wide shot", "Kingdom Life Christian Centre · Main Sanctuary"),
    },
    {
      key: "recording" as const,
      title: "Sermon recording — The Faithful Steward",
      mediaType: "LIVESTREAM_RECORDING" as const,
      serviceId: IDS.services.past,
      departmentId: IDS.departments.livestream,
      description: "Full livestream recording of the sermon.",
      eventDate: lagosDate(pastDate, "10:00"),
      lifecycle: "PUBLISHED" as const,
      publishingStatus: "PUBLISHED" as const,
      tags: ["sermon", "stewardship"],
      uploadedById: IDS.users.admin,
      approvedById: IDS.users.lead,
      approvedAt: new Date(Date.now() - 13 * 86_400_000),
      publishedAt: new Date(Date.now() - 12 * 86_400_000),
      filename: "sermon-faithful-steward-transcript.txt",
      mimeType: "text/plain",
      content: textFile([
        "Church Media OS — demonstration recording placeholder",
        "",
        "Sermon: The Faithful Steward",
        "Service: Sunday Celebration Service",
        "This text file stands in for the published livestream recording.",
        "The original file is preserved as version 1; edited versions are added, never overwritten.",
      ]),
    },
    {
      key: "poster" as const,
      title: "Youth programme poster",
      mediaType: "GRAPHIC" as const,
      serviceId: null,
      departmentId: IDS.departments.media,
      description: "Poster for the upcoming youth programme, awaiting review.",
      eventDate: lagosDate(daysFromToday(10), "16:00"),
      lifecycle: "REVIEW" as const,
      publishingStatus: "UNPUBLISHED" as const,
      tags: ["youth", "poster"],
      uploadedById: IDS.users.volunteer,
      approvedById: null,
      approvedAt: null,
      publishedAt: null,
      filename: "youth-programme-poster.svg",
      mimeType: "image/svg+xml",
      content: svgPlaceholder("Youth Programme", "Friday · 4:00 PM · Fellowship Hall", "#8FB3A6"),
    },
    {
      key: "inventory" as const,
      title: "Equipment inventory sheet",
      mediaType: "DOCUMENT" as const,
      serviceId: null,
      departmentId: IDS.departments.media,
      description: "Current equipment inventory exported from the media store.",
      eventDate: lagosDate(daysFromToday(-5), "12:00"),
      lifecycle: "ORIGINAL" as const,
      publishingStatus: "UNPUBLISHED" as const,
      tags: ["inventory", "equipment"],
      uploadedById: IDS.users.admin,
      approvedById: null,
      approvedAt: null,
      publishedAt: null,
      filename: "equipment-inventory.csv",
      mimeType: "text/csv",
      content: textFile([
        "asset_tag,name,condition",
        "CAM-01,Sony FX3 cinema camera,GOOD",
        "CAM-02,Canon EOS R6 camera,FAIR",
        "AUD-01,Yamaha MG16XU mixing console,GOOD",
        "STR-01,Livestream workstation,NEEDS_REPAIR",
      ]),
    },
  ];

  const storage = getStorage();
  if (!storage) {
    console.warn("[seed] No storage driver configured — media assets will be created without files.");
  }

  for (const media of mediaRows) {
    const assetId = IDS.media[media.key];
    await prisma.mediaAsset.upsert({
      where: { id: assetId },
      update: {
        title: media.title,
        mediaType: media.mediaType,
        serviceId: media.serviceId,
        departmentId: media.departmentId,
        description: media.description,
        eventDate: media.eventDate,
        lifecycle: media.lifecycle,
        publishingStatus: media.publishingStatus,
        tags: media.tags,
        uploadedById: media.uploadedById,
        approvedById: media.approvedById,
        approvedAt: media.approvedAt,
        publishedAt: media.publishedAt,
        isDemo: true,
      },
      create: {
        id: assetId,
        institutionId: institution.id,
        title: media.title,
        originalFilename: media.filename,
        mediaType: media.mediaType,
        serviceId: media.serviceId,
        departmentId: media.departmentId,
        description: media.description,
        eventDate: media.eventDate,
        lifecycle: media.lifecycle,
        publishingStatus: media.publishingStatus,
        tags: media.tags,
        uploadedById: media.uploadedById,
        approvedById: media.approvedById,
        approvedAt: media.approvedAt,
        publishedAt: media.publishedAt,
        isDemo: true,
      },
    });

    if (!storage) continue;

    const key = `${institution.id}/demo/${media.filename}`;
    const stored = await storeDemoFile(key, media.content, media.mimeType);
    if (!stored) {
      console.warn(`[seed] Could not store ${media.filename}; media version skipped.`);
      continue;
    }

    await prisma.mediaAsset.update({
      where: { id: assetId },
      data: {
        storageKey: stored.key,
        checksum: stored.checksum,
        sizeBytes: stored.sizeBytes,
        mimeType: stored.mimeType,
      },
    });

    const versionId = IDS.mediaVersions[`${media.key}1` as keyof typeof IDS.mediaVersions];
    await prisma.mediaVersion.upsert({
      where: { id: versionId },
      update: {
        storageKey: stored.key,
        filename: media.filename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        checksum: stored.checksum,
        isOriginal: true,
      },
      create: {
        id: versionId,
        institutionId: institution.id,
        mediaAssetId: assetId,
        versionNumber: 1,
        storageKey: stored.key,
        filename: media.filename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        checksum: stored.checksum,
        note: "Original upload",
        isOriginal: true,
        createdById: media.uploadedById,
      },
    });
  }

  if (storage) {
    const graded = svgPlaceholder("Sunday worship — graded", "Colour-graded edit · demonstration", "#D9B978");
    const gradedKey = `${institution.id}/demo/sunday-worship-wide-graded.svg`;
    const stored = await storeDemoFile(gradedKey, graded, "image/svg+xml");
    if (stored) {
      await prisma.mediaVersion.upsert({
        where: { id: IDS.mediaVersions.photo2 },
        update: {
          storageKey: stored.key,
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
        },
        create: {
          id: IDS.mediaVersions.photo2,
          institutionId: institution.id,
          mediaAssetId: IDS.media.photo,
          versionNumber: 2,
          storageKey: stored.key,
          filename: "sunday-worship-wide-graded.svg",
          mimeType: "image/svg+xml",
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
          note: "Colour graded for publishing",
          isOriginal: false,
          createdById: IDS.users.admin,
        },
      });
    }
  }

  const archiveRows = [
    {
      id: IDS.archive.service,
      title: "Sunday Celebration Service — record",
      description: "Institutional record for the completed Sunday service, including production notes.",
      category: "SERVICE" as const,
      recordDate: lagosDate(pastDate, "12:00"),
      tags: ["service", "sunday"],
      referenceCode: "KLCC-2026-014",
      serviceId: IDS.services.past,
      mediaAssetId: null,
    },
    {
      id: IDS.archive.sermon,
      title: "Sermon recording — The Faithful Steward",
      description: "Published sermon recording preserved in the institutional archive.",
      category: "SERMON_RECORDING" as const,
      recordDate: lagosDate(pastDate, "12:00"),
      tags: ["sermon", "stewardship"],
      referenceCode: "KLCC-SER-014",
      serviceId: IDS.services.past,
      mediaAssetId: IDS.media.recording,
    },
    {
      id: IDS.archive.manual,
      title: "Media department operations manual",
      description: "Operating procedures for services, equipment custody and media approval.",
      category: "POLICY_MANUAL" as const,
      recordDate: lagosDate(daysFromToday(-60), "12:00"),
      tags: ["policy", "operations"],
      referenceCode: "KLCC-POL-003",
      serviceId: null,
      mediaAssetId: null,
    },
    {
      id: IDS.archive.decision,
      title: "Livestream upgrade decision",
      description: "Decision to upgrade the livestream workstation and add a backup encoder.",
      category: "DECISION" as const,
      recordDate: lagosDate(daysFromToday(-30), "12:00"),
      tags: ["decision", "livestream"],
      referenceCode: "KLCC-DEC-009",
      serviceId: null,
      mediaAssetId: null,
    },
  ];

  for (const record of archiveRows) {
    let stored: { key: string; checksum: string; sizeBytes: number; mimeType: string } | null = null;
    if (storage && record.id === IDS.archive.manual) {
      const manualKey = `${institution.id}/demo/media-operations-manual.txt`;
      stored = await storeDemoFile(
        manualKey,
        textFile([
          "Church Media OS — demonstration archive document",
          "",
          "1. Sunday service production",
          "2. Equipment custody",
          "3. Media approval and publishing",
          "4. Incident reporting",
        ]),
        "text/plain",
      );
    }

    await prisma.archiveRecord.upsert({
      where: { id: record.id },
      update: {
        title: record.title,
        description: record.description,
        category: record.category,
        recordDate: record.recordDate,
        tags: record.tags,
        referenceCode: record.referenceCode,
        serviceId: record.serviceId,
        mediaAssetId: record.mediaAssetId,
        ...(stored
          ? {
              storageKey: stored.key,
              filename: "media-operations-manual.txt",
              mimeType: stored.mimeType,
              sizeBytes: stored.sizeBytes,
              checksum: stored.checksum,
            }
          : {}),
      },
      create: {
        id: record.id,
        institutionId: institution.id,
        title: record.title,
        description: record.description,
        category: record.category,
        recordDate: record.recordDate,
        tags: record.tags,
        referenceCode: record.referenceCode,
        serviceId: record.serviceId,
        mediaAssetId: record.mediaAssetId,
        createdById: IDS.users.owner,
        isDemo: true,
        ...(stored
          ? {
              storageKey: stored.key,
              filename: "media-operations-manual.txt",
              mimeType: stored.mimeType,
              sizeBytes: stored.sizeBytes,
              checksum: stored.checksum,
            }
          : {}),
      },
    });
  }

  const activityRows = [
    { id: IDS.activity.a1, actorName: "Grace Adamu", actorId: IDS.users.owner, action: "service.created", entityType: "service", entityId: IDS.services.upcoming, summary: "Created Sunday Celebration Service", createdAt: new Date(Date.now() - 5 * 86_400_000) },
    { id: IDS.activity.a2, actorName: "Ruth Yakubu", actorId: IDS.users.lead, action: "task.assigned", entityType: "task", entityId: IDS.tasks.confirmCameras, summary: "Assigned “Confirm camera operators and positions” to Samuel Bature", createdAt: new Date(Date.now() - 4 * 86_400_000) },
    { id: IDS.activity.a3, actorName: "Peter John", actorId: IDS.users.volunteer, action: "task.completed", entityType: "task", entityId: IDS.tasks.chargeMics, summary: "Completed “Charge all wireless microphones”", createdAt: new Date(Date.now() - 6 * 3_600_000) },
    { id: IDS.activity.a4, actorName: "Ruth Yakubu", actorId: IDS.users.lead, action: "equipment.checked_out", entityType: "equipment", entityId: IDS.equipment.cam2, summary: "Checked out Canon EOS R6 camera to Ruth Yakubu", createdAt: new Date(Date.now() - 2 * 86_400_000) },
    { id: IDS.activity.a5, actorName: "Daniel Okoro", actorId: IDS.users.admin, action: "equipment.returned", entityType: "equipment", entityId: IDS.equipment.cam1, summary: "Recorded return of Sony FX3 cinema camera", createdAt: new Date(Date.now() - 18 * 86_400_000) },
    { id: IDS.activity.a6, actorName: "Daniel Okoro", actorId: IDS.users.admin, action: "incident.reported", entityType: "equipment", entityId: IDS.equipment.cam2, summary: "Reported “Camera 2 overheated during second service”", createdAt: lagosDate(pastDate, "11:00") },
    { id: IDS.activity.a7, actorName: "Samuel Bature", actorId: IDS.users.volunteer, action: "media.uploaded", entityType: "media", entityId: IDS.media.photo, summary: "Uploaded “Sunday worship — wide shot”", createdAt: new Date(Date.now() - 11 * 86_400_000) },
    { id: IDS.activity.a8, actorName: "Ruth Yakubu", actorId: IDS.users.lead, action: "media.approved", entityType: "media", entityId: IDS.media.photo, summary: "Approved “Sunday worship — wide shot”", createdAt: new Date(Date.now() - 10 * 86_400_000) },
    { id: IDS.activity.a9, actorName: "Ruth Yakubu", actorId: IDS.users.lead, action: "media.published", entityType: "media", entityId: IDS.media.recording, summary: "Published “Sermon recording — The Faithful Steward”", createdAt: new Date(Date.now() - 12 * 86_400_000) },
    { id: IDS.activity.a10, actorName: "Grace Adamu", actorId: IDS.users.owner, action: "archive.created", entityType: "archive", entityId: IDS.archive.service, summary: "Archived “Sunday Celebration Service — record”", createdAt: new Date(Date.now() - 13 * 86_400_000) },
    { id: IDS.activity.a11, actorName: "Grace Adamu", actorId: IDS.users.owner, action: "membership.created", entityType: "membership", entityId: IDS.memberships.lead, summary: "Added Ruth Yakubu as Department Lead", createdAt: new Date(Date.now() - 90 * 86_400_000) },
    { id: IDS.activity.a12, actorName: "Ruth Yakubu", actorId: IDS.users.lead, action: "training.completed", entityType: "volunteer", entityId: IDS.volunteers.samuel, summary: "Recorded completed training “Camera foundations” for Samuel Bature", createdAt: new Date(Date.now() - 30 * 86_400_000) },
  ];
  for (const event of activityRows) {
    await prisma.activityEvent.upsert({
      where: { id: event.id },
      update: { summary: event.summary, createdAt: event.createdAt },
      create: { ...event, institutionId: institution.id },
    });
  }


  // Additional deterministic records for the Kingdom Life Christian Centre sales demo.
  // createMany + skipDuplicates keeps this extension safe to re-run without touching
  // any other institution or replacing records already edited in the demo.
  const demoDepartments = [IDS.departments.media, IDS.departments.sound, IDS.departments.livestream, IDS.departments.photography];
  const extraVolunteerIds = Array.from({ length: 19 }, (_, i) => id(1000 + i));
  await prisma.volunteerProfile.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 19 }, (_, i) => ({
      id: extraVolunteerIds[i],
      institutionId: institution.id,
      fullName: [
        "Naomi Danladi", "Michael Eze", "Favour James", "Samuel Okafor", "Blessing Musa",
        "Daniel Auta", "Hannah Peter", "Josephine Bello", "Emmanuel Dogo", "Ruth Nwosu",
        "David Gyang", "Martha Sule", "Caleb Ibrahim", "Esther Luka", "Pauline James",
        "Joshua Eze", "Grace Audu", "Timothy Nwachukwu", "Sarah Yakubu",
      ][i],
      email: `volunteer.${i + 6}@klcc-demo.churchmediaos.app`,
      phone: `+234 80${String(50000000 + i).slice(0, 8)}`,
      departmentId: demoDepartments[i % demoDepartments.length],
      experienceLevel: (["BEGINNER", "INTERMEDIATE", "EXPERIENCED", "LEAD"] as const)[i % 4],
      availability: (["WEEKLY", "BIWEEKLY", "MONTHLY", "ON_CALL"] as const)[i % 4],
      joinedAt: new Date(Date.now() - (30 + i * 11) * 86_400_000),
      mentorshipNotes: [
        "Paired with a department lead for supervised service rotations.",
        "Available for scheduled Sunday and midweek assignments.",
        "Completing practical training before independent duty.",
        "Experienced volunteer supporting team handovers.",
      ][i % 4],
      isActive: i !== 17,
      isDemo: true,
    })),
  });

  const extraEquipmentIds = Array.from({ length: 26 }, (_, i) => id(1100 + i));
  await prisma.equipment.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 26 }, (_, i) => ({
      id: extraEquipmentIds[i],
      institutionId: institution.id,
      assetTag: `KLCC-MEDIA-${String(i + 10).padStart(3, "0")}`,
      name: [
        "Sony FX30 Camera", "Canon EOS R8 Camera", "24–70mm Zoom Lens", "70–200mm Telephoto Lens",
        "Tripod with Fluid Head", "Wireless Lavalier Kit", "Handheld Wireless Microphone",
        "Digital Audio Mixer", "Stage Monitor Speaker", "Active PA Speaker", "HDMI Video Switcher",
        "SDI Distribution Amplifier", "Streaming Workstation", "Backup Streaming Laptop",
        "Capture Card", "LED Panel Light", "Softbox Lighting Kit", "Camera Battery Set",
        "V-Mount Battery", "Portable SSD 2TB", "SD Card 256GB", "Audio DI Box",
        "XLR Cable Set", "In-Ear Monitor System", "Network Router", "UPS Backup Unit",
      ][i],
      category: ["Camera", "Audio", "Lighting", "Video", "Accessories"][i % 5],
      brand: ["Sony", "Canon", "Shure", "Yamaha", "Blackmagic Design", "Aputure"][i % 6],
      model: `KLCC-${String(i + 1).padStart(2, "0")}`,
      acquiredAt: new Date(Date.now() - (120 + i * 17) * 86_400_000),
      condition: (["GOOD", "GOOD", "FAIR", "NEEDS_REPAIR"] as const)[i % 4],
      custodyStatus: i % 9 === 0 ? "CHECKED_OUT" : "AVAILABLE",
      departmentId: demoDepartments[i % demoDepartments.length],
      storageLocation: ["Equipment Room A", "Control Booth", "Sound Store", "Media Office"][i % 4],
      notes: i % 4 === 3 ? "Flagged for inspection before next major programme." : "Demonstration inventory record; verify condition during routine checks.",
      isDemo: true,
    })),
  });

  const extraServiceIds = Array.from({ length: 9 }, (_, i) => id(1200 + i));
  await prisma.service.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 9 }, (_, i) => {
      const start = new Date(Date.now() + (i < 3 ? (i + 1) * 86_400_000 : -(i - 2) * 7 * 86_400_000));
      start.setHours([8, 10, 17, 18][i % 4], 0, 0, 0);
      return {
        id: extraServiceIds[i],
        institutionId: institution.id,
        departmentId: IDS.departments.media,
        title: [
          "Wednesday Bible Study", "Youth Encounter Night", "Sunday Celebration Service",
          "Choir and Worship Rehearsal", "Leadership Prayer Summit", "Community Outreach",
          "Sunday Celebration Service", "Workers Training and Equipping", "Christmas Praise Celebration",
        ][i],
        description: [
          "Midweek teaching and congregational worship with in-room audio support.",
          "Youth-led worship, testimonies and a short teaching session.",
          "Full Sunday production with sound, cameras, slides and livestream preparation.",
        ][i % 3],
        startsAt: start,
        endsAt: new Date(start.getTime() + 2 * 60 * 60 * 1000),
        venue: ["Main Auditorium", "Youth Hall", "Fellowship Centre"][i % 3],
        status: (["PLANNED", "PREPARING", "COMPLETED", "IN_PROGRESS"] as const)[i % 4],
        notes: "Demonstration schedule. Team briefing, equipment checks and media handover are recorded in the connected workflows.",
        createdById: IDS.users.owner,
        isDemo: true,
      };
    }),
  });

  const allServiceIds = [...Object.values(IDS.services), ...extraServiceIds];
  const allVolunteerIds = [...Object.values(IDS.volunteers), ...extraVolunteerIds];
  const extraTaskIds = Array.from({ length: 40 }, (_, i) => id(1300 + i));
  await prisma.productionTask.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 40 }, (_, i) => ({
      id: extraTaskIds[i],
      institutionId: institution.id,
      serviceId: allServiceIds[i % allServiceIds.length],
      departmentId: demoDepartments[i % demoDepartments.length],
      title: [
        "Confirm camera positions and operator rotation", "Complete front-of-house sound check",
        "Prepare sermon lower-thirds and scripture slides", "Run livestream connection and backup test",
        "Charge camera batteries and label media cards", "Inspect wireless microphone channels",
        "Prepare stage lighting cues", "Brief volunteers on service run-of-show",
        "Check recording levels and storage capacity", "Export approved event graphics",
      ][i % 10],
      description: [
        "Confirm the assigned operator, equipment and fallback plan with the department lead.",
        "Complete the checklist, record any issue and update the service readiness status.",
        "Verify the final asset with the service lead before the production deadline.",
        "Record completion notes so the next team can follow the handover.",
      ][i % 4],
      status: (["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"] as const)[i % 4],
      priority: (["NORMAL", "HIGH", "LOW", "URGENT"] as const)[i % 4],
      dueAt: new Date(Date.now() + (i % 7 - 3) * 86_400_000),
      assigneeVolunteerId: allVolunteerIds[i % allVolunteerIds.length],
      createdById: IDS.users.lead,
      notes: i % 4 === 0 ? "Confirm dependencies during the team briefing." : null,
      completionNotes: i % 4 === 3 ? "Completed and handed over to the service lead." : null,
      completedAt: i % 4 === 3 ? new Date(Date.now() - i * 3_600_000) : null,
      isDemo: true,
    })),
  });

  await prisma.serviceAssignment.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 24 }, (_, i) => ({
      id: id(1600 + i),
      institutionId: institution.id,
      serviceId: allServiceIds[i % allServiceIds.length],
      volunteerId: allVolunteerIds[(i * 3) % allVolunteerIds.length],
      position: ["Camera 1", "Audio", "Livestream Director", "Photography", "Slides Operator", "Stage Support"][i % 6],
      callTime: new Date(Date.now() + (i % 5) * 86_400_000 - 60 * 60 * 1000),
      status: (["ASSIGNED", "CONFIRMED", "COMPLETED", "DECLINED"] as const)[i % 4],
      notes: i % 4 === 3 ? "Declined; department lead to confirm a replacement." : "Role and call time confirmed with the volunteer.",
    })),
  });


  await prisma.volunteerSkill.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 38 }, (_, i) => ({
      id: id(1700 + i),
      institutionId: institution.id,
      volunteerId: extraVolunteerIds[Math.floor(i / 2)],
      name: [
        "Camera operation", "Framing and composition", "Live audio mixing", "Microphone management",
        "Livestream direction", "Video switching", "Photography", "Lighting setup",
        "Graphics preparation", "Presentation slides", "Video editing", "Media archiving",
      ][i % 12],
      level: 2 + (i % 4),
    })),
  });

  await prisma.trainingRecord.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 12 }, (_, i) => ({
      id: id(1800 + i),
      institutionId: institution.id,
      volunteerId: extraVolunteerIds[i],
      title: [
        "Camera foundations and safe handling", "Live sound check workflow",
        "Livestream run-of-show and failover", "Media file naming and archive practice",
      ][i % 4],
      provider: "KLCC Media Team",
      status: (["COMPLETED", "IN_PROGRESS", "PLANNED"] as const)[i % 3],
      completedAt: i % 3 === 0 ? new Date(Date.now() - (i + 10) * 86_400_000) : null,
      notes: "Fictional training record for the sales demonstration.",
    })),
  });

  await prisma.serviceEquipment.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 20 }, (_, i) => ({
      id: id(1900 + i),
      institutionId: institution.id,
      serviceId: allServiceIds[i % allServiceIds.length],
      equipmentId: extraEquipmentIds[(i * 5) % extraEquipmentIds.length],
      note: "Allocated for the service; confirm checkout and return during the equipment handover.",
    })),
  });

  await prisma.maintenanceRecord.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 10 }, (_, i) => ({
      id: id(2000 + i),
      institutionId: institution.id,
      equipmentId: extraEquipmentIds[i],
      title: [
        "Quarterly camera sensor and lens inspection", "Wireless microphone battery health check",
        "Streaming workstation software and storage review", "Lighting stand and power cable inspection",
        "Audio mixer channel and fader cleaning",
      ][i % 5],
      description: "Routine maintenance record for demonstration purposes.",
      status: (["COMPLETED", "SCHEDULED", "IN_PROGRESS"] as const)[i % 3],
      performedAt: i % 3 === 0 ? new Date(Date.now() - (i + 2) * 86_400_000) : null,
      performedBy: i % 3 === 0 ? "Daniel Okoro — Media Operations" : null,
      cost: i % 3 === 0 ? 15000 + i * 1250 : null,
      createdById: IDS.users.admin,
    })),
  });

  await prisma.incident.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 8 }, (_, i) => ({
      id: id(2100 + i),
      institutionId: institution.id,
      equipmentId: extraEquipmentIds[i],
      serviceId: allServiceIds[i % allServiceIds.length],
      title: [
        "Wireless microphone signal drop during rehearsal", "Camera battery depleted before service close",
        "Livestream audio level mismatch", "Tripod quick-release plate requires replacement",
      ][i % 4],
      description: "Fictional incident record showing issue reporting, ownership and resolution history.",
      severity: (["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const)[i % 4],
      status: (["RESOLVED", "OPEN", "INVESTIGATING"] as const)[i % 3],
      occurredAt: new Date(Date.now() - (i + 1) * 4 * 86_400_000),
      reportedById: IDS.users.lead,
      resolvedAt: i % 3 === 0 ? new Date(Date.now() - (i + 1) * 3 * 86_400_000) : null,
      resolutionNotes: i % 3 === 0 ? "Inspected, documented and returned to service after verification." : null,
      isDemo: true,
    })),
  });

  const extraMediaIds = Array.from({ length: 26 }, (_, i) => id(1400 + i));
  await prisma.mediaAsset.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 26 }, (_, i) => ({
      id: extraMediaIds[i],
      institutionId: institution.id,
      serviceId: allServiceIds[i % allServiceIds.length],
      departmentId: demoDepartments[i % demoDepartments.length],
      title: [
        "Sunday worship wide photograph", "Pastor's message — Faith in Action", "Youth Encounter event poster",
        "Choir rehearsal highlights", "Community outreach photo selection", "Sunday service audio master",
        "Bible study announcement graphic", "Volunteer orientation handout", "Praise night camera recording",
      ][i % 9] + (i >= 9 ? ` — item ${i + 1}` : ""),
      originalFilename: `klcc-demo-media-${String(i + 1).padStart(3, "0")}.${i % 3 === 0 ? "jpg" : i % 3 === 1 ? "mp4" : "pdf"}`,
      mediaType: (["PHOTO", "VIDEO", "GRAPHIC", "AUDIO", "DOCUMENT", "LIVESTREAM_RECORDING"] as const)[i % 6],
      description: "Fictional demonstration metadata only. No real church member, service recording or media file is represented.",
      eventDate: new Date(Date.now() - (i + 1) * 2 * 86_400_000),
      uploadedById: IDS.users.admin,
      lifecycle: (["ORIGINAL", "REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"] as const)[i % 5],
      publishingStatus: (["UNPUBLISHED", "SCHEDULED", "PUBLISHED", "WITHDRAWN"] as const)[i % 4],
      tags: ["demonstration", ["worship", "sermon", "youth", "outreach", "training"][i % 5]],
      isDemo: true,
    })),
  });

  const extraArchiveIds = Array.from({ length: 21 }, (_, i) => id(1500 + i));
  await prisma.archiveRecord.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 21 }, (_, i) => ({
      id: extraArchiveIds[i],
      institutionId: institution.id,
      title: [
        "Sunday service production record", "Sermon recording register", "Media team training notes",
        "Equipment inspection report", "Volunteer rota and handover", "Youth programme publication",
        "Livestream incident review",
      ][i % 7] + ` — ${String(i + 1).padStart(2, "0")}`,
      description: "Fictional demonstration archive entry showing how service records, media, operational decisions and technical reports can be preserved.",
      category: (["SERVICE", "PROGRAMME", "SERMON_RECORDING", "PUBLICATION", "MEDIA_ASSET", "TECHNICAL_REPORT", "DECISION"] as const)[i % 7],
      recordDate: new Date(Date.now() - (i + 5) * 3 * 86_400_000),
      tags: ["demonstration", "operations", ["service", "media", "equipment", "volunteers"][i % 4]],
      referenceCode: `KLCC-ARCH-${String(i + 1).padStart(3, "0")}`,
      serviceId: allServiceIds[i % allServiceIds.length],
      mediaAssetId: extraMediaIds[i % extraMediaIds.length],
      createdById: IDS.users.owner,
      isDemo: true,
    })),
  });

  const counts = {
    services: await prisma.service.count({ where: { institutionId: institution.id } }),
    tasks: await prisma.productionTask.count({ where: { institutionId: institution.id } }),
    equipment: await prisma.equipment.count({ where: { institutionId: institution.id } }),
    volunteers: await prisma.volunteerProfile.count({ where: { institutionId: institution.id } }),
    media: await prisma.mediaAsset.count({ where: { institutionId: institution.id } }),
    archive: await prisma.archiveRecord.count({ where: { institutionId: institution.id } }),
    activity: await prisma.activityEvent.count({ where: { institutionId: institution.id } }),
  };

  console.log(`[seed] Demonstration institution ready: ${institution.name} (${institution.slug})`);
  console.log(`[seed] ${JSON.stringify(counts)}`);
  console.log("[seed] Sign in with demonstration mode as owner@klcc-demo.churchmediaos.app, lead@klcc-demo.churchmediaos.app, volunteer@klcc-demo.churchmediaos.app or viewer@klcc-demo.churchmediaos.app");
}

main()
  .catch((error) => {
    if (error instanceof UnsafeDatabaseError) {
      console.error(`[seed] ${error.message}`);
      process.exit(1);
    }
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
