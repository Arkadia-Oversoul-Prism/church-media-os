import type { Metadata } from "next";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { createEquipmentAction } from "@/app/actions/equipment";
import { AccessDenied } from "@/components/domain/access-denied";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Register equipment" };

export default async function NewEquipmentPage() {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "equipment.create")) return <AccessDenied />;

  const departments = await prisma.department.findMany({
    where: { institutionId: ctx.institution.id, isActive: true },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <PageHeader
        eyebrow="Equipment stewardship"
        title="Register equipment"
        description="Give every asset a unique identifier. Identifiers and serial numbers are unique within the institution."
      />

      <Card className="max-w-3xl">
        <CardHeader title="Equipment record" />
        <CardBody>
          <ActionForm action={createEquipmentAction} submitLabel="Register equipment" pendingLabel="Registering…" variant="brass">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Asset identifier" htmlFor="assetTag" required hint="Unique, e.g. CAM-01 or AUD-03.">
                <Input id="assetTag" name="assetTag" placeholder="CAM-01" required />
              </Field>
              <Field label="Name" htmlFor="name" required>
                <Input id="name" name="name" placeholder="Sony FX3 cinema camera" required />
              </Field>
              <Field label="Category" htmlFor="category" required>
                <Input id="category" name="category" placeholder="Camera" required />
              </Field>
              <Field label="Department" htmlFor="departmentId">
                <Select id="departmentId" name="departmentId" defaultValue={ctx.membership.departmentId ?? ""}>
                  <option value="">No department</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Brand" htmlFor="brand">
                <Input id="brand" name="brand" placeholder="Sony" />
              </Field>
              <Field label="Model" htmlFor="model">
                <Input id="model" name="model" placeholder="ILME-FX3" />
              </Field>
              <Field label="Serial number" htmlFor="serialNumber" hint="Unique when provided.">
                <Input id="serialNumber" name="serialNumber" />
              </Field>
              <Field label="Acquisition date" htmlFor="acquiredDate">
                <Input id="acquiredDate" name="acquiredDate" type="date" />
              </Field>
              <Field label="Purchase value" htmlFor="purchaseValue" hint="Optional. Stored in the institution currency.">
                <Input id="purchaseValue" name="purchaseValue" type="number" min={0} step="0.01" />
              </Field>
              <Field label="Condition" htmlFor="condition" required>
                <Select id="condition" name="condition" defaultValue="GOOD">
                  <option value="GOOD">Good</option>
                  <option value="FAIR">Fair</option>
                  <option value="NEEDS_REPAIR">Needs repair</option>
                  <option value="RETIRED">Retired</option>
                </Select>
              </Field>
              <Field label="Storage location" htmlFor="storageLocation">
                <Input id="storageLocation" name="storageLocation" placeholder="Media store, cabinet B" />
              </Field>
              <Field label="Notes" htmlFor="notes" className="md:col-span-2">
                <Textarea id="notes" name="notes" />
              </Field>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}
