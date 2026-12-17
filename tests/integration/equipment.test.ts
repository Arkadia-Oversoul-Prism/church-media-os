import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError } from "@/lib/errors";
import { checkoutEquipment, returnEquipment } from "@/lib/domain/equipment";
import { prisma } from "@/lib/db";
import { activityCount, createFixture, resetTestData, type Fixture } from "../helpers/fixture";

let fixture: Fixture;

beforeEach(async () => {
  await resetTestData();
  fixture = await createFixture();
});

describe("equipment custody", () => {
  it("checks out available equipment and records activity", async () => {
    const before = await activityCount(fixture.institutionId, "equipment.checked_out");
    const custody = await checkoutEquipment(fixture.ctx.ADMIN, {
      equipmentId: fixture.equipment.available,
      holderName: "Samuel Bature",
      dueDate: "2026-12-31",
    });

    expect(custody.holderName).toBe("Samuel Bature");
    expect(custody.returnedAt).toBeNull();

    const equipment = await prisma.equipment.findUniqueOrThrow({ where: { id: fixture.equipment.available } });
    expect(equipment.custodyStatus).toBe("CHECKED_OUT");
    expect(await activityCount(fixture.institutionId, "equipment.checked_out")).toBe(before + 1);
  });

  it("refuses to check out the same equipment twice", async () => {
    await checkoutEquipment(fixture.ctx.ADMIN, { equipmentId: fixture.equipment.available });

    await expect(
      checkoutEquipment(fixture.ctx.OWNER, { equipmentId: fixture.equipment.available }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses to check out retired equipment", async () => {
    await expect(
      checkoutEquipment(fixture.ctx.ADMIN, { equipmentId: fixture.equipment.retired }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("preserves custody history when equipment is returned", async () => {
    const custody = await checkoutEquipment(fixture.ctx.ADMIN, { equipmentId: fixture.equipment.available });
    await returnEquipment(fixture.ctx.ADMIN, { custodyId: custody.id, conditionIn: "FAIR" });

    const history = await prisma.equipmentCustody.findMany({
      where: { equipmentId: fixture.equipment.available },
      orderBy: { checkedOutAt: "asc" },
    });
    expect(history).toHaveLength(1);
    expect(history[0].returnedAt).not.toBeNull();
    expect(history[0].conditionIn).toBe("FAIR");

    const equipment = await prisma.equipment.findUniqueOrThrow({ where: { id: fixture.equipment.available } });
    expect(equipment.custodyStatus).toBe("AVAILABLE");
    expect(equipment.condition).toBe("FAIR");

    const second = await checkoutEquipment(fixture.ctx.ADMIN, { equipmentId: fixture.equipment.available });
    expect(second.id).not.toBe(custody.id);

    const afterSecond = await prisma.equipmentCustody.findMany({
      where: { equipmentId: fixture.equipment.available },
    });
    expect(afterSecond).toHaveLength(2);
  });

  it("does not write activity for a failed checkout", async () => {
    const before = await activityCount(fixture.institutionId);
    await expect(
      checkoutEquipment(fixture.ctx.ADMIN, { equipmentId: fixture.equipment.retired }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await activityCount(fixture.institutionId)).toBe(before);
  });

  it("rejects a second return of the same custody record", async () => {
    const custody = await checkoutEquipment(fixture.ctx.ADMIN, { equipmentId: fixture.equipment.available });
    await returnEquipment(fixture.ctx.ADMIN, { custodyId: custody.id, conditionIn: "GOOD" });

    await expect(
      returnEquipment(fixture.ctx.ADMIN, { custodyId: custody.id, conditionIn: "GOOD" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
