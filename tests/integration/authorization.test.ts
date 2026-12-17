import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { createEquipment, getEquipmentDetail } from "@/lib/domain/equipment";
import { createService, getServiceDetail } from "@/lib/domain/services";
import { inviteMember } from "@/lib/domain/settings";
import { listVolunteers } from "@/lib/domain/volunteers";
import { createFixture, resetTestData, type Fixture } from "../helpers/fixture";

const serviceInput = {
  title: "Evening Service",
  date: "2026-12-20",
  time: "18:00",
  durationMinutes: 90,
  venue: "Main Hall",
  status: "PLANNED",
};

const equipmentInput = {
  assetTag: "NEW-01",
  name: "New camera",
  category: "Camera",
  condition: "GOOD",
};

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

describe("role enforcement", () => {
  it("rejects a volunteer creating a service", async () => {
    await expect(createService(fixture.ctx.VOLUNTEER, serviceInput)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects a viewer registering equipment", async () => {
    await expect(createEquipment(fixture.ctx.VIEWER, equipmentInput)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects a viewer adding volunteers", async () => {
    const { createVolunteer } = await import("@/lib/domain/volunteers");
    await expect(
      createVolunteer(fixture.ctx.VIEWER, {
        fullName: "New Volunteer",
        experienceLevel: "BEGINNER",
        availability: "WEEKLY",
        isActive: "on",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("allows viewers to read volunteers but not to manage them", async () => {
    const volunteers = await listVolunteers(fixture.ctx.VIEWER);
    expect(Array.isArray(volunteers)).toBe(true);
  });

  it("rejects a department lead writing into another department", async () => {
    await expect(
      createEquipment(fixture.ctx.DEPARTMENT_LEAD, { ...equipmentInput, departmentId: fixture.departments.sound }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("allows a department lead to write inside their own department", async () => {
    const equipment = await createEquipment(fixture.ctx.DEPARTMENT_LEAD, {
      ...equipmentInput,
      departmentId: fixture.departments.media,
    });
    expect(equipment.departmentId).toBe(fixture.departments.media);
    expect(equipment.institutionId).toBe(fixture.institutionId);
  });

  it("rejects membership management by a volunteer", async () => {
    await expect(
      inviteMember(fixture.ctx.VOLUNTEER, {
        email: "new.person@example.com",
        roleKey: "ADMIN",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("identity and institution scoping", () => {
  it("ignores client-supplied institutionId and creator identity", async () => {
    const other = await createFixture();
    const service = await createService(fixture.ctx.ADMIN, {
      ...serviceInput,
      institutionId: other.institutionId,
      createdById: other.ctx.OWNER.user.id,
      userId: other.ctx.OWNER.user.id,
    });

    expect(service.institutionId).toBe(fixture.institutionId);
    expect(service.createdById).toBe(fixture.ctx.ADMIN.user.id);
  });

  it("cannot read another institution's service by id", async () => {
    const other = await createFixture();
    expect(await getServiceDetail(other.ctx.OWNER, fixture.serviceId)).toBeNull();
  });

  it("cannot read another institution's equipment by id", async () => {
    const other = await createFixture();
    expect(await getEquipmentDetail(other.ctx.OWNER, fixture.equipment.available)).toBeNull();
  });

  it("cannot check out another institution's equipment", async () => {
    const other = await createFixture();
    const { checkoutEquipment } = await import("@/lib/domain/equipment");
    await expect(
      checkoutEquipment(other.ctx.OWNER, { equipmentId: fixture.equipment.available }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("membership administration", () => {
  it("creates a membership once and rejects duplicates", async () => {
    const created = await inviteMember(fixture.ctx.OWNER, {
      email: "new.person@example.com",
      displayName: "New Person",
      roleKey: "VIEWER",
    });
    expect(created.institutionId).toBe(fixture.institutionId);

    await expect(
      inviteMember(fixture.ctx.OWNER, { email: "new.person@example.com", roleKey: "VIEWER" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
