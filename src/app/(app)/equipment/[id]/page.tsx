import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Wrench } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { getEquipmentDetail } from "@/lib/domain/equipment";
import { listServiceOptions } from "@/lib/domain/services";
import {
  addMaintenanceAction,
  checkoutEquipmentAction,
  reportIncidentAction,
  resolveIncidentFormAction,
  returnEquipmentAction,
  updateEquipmentAction,
} from "@/app/actions/equipment";
import { ActivityFeed } from "@/components/domain/activity-feed";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { formatDate, formatDateTime, formatCurrency, formatServiceLabel, utcToZonedDateInput } from "@/lib/format";
import { KeyValue, Timeline } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Equipment" };

export default async function EquipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageContext();
  const { id } = await params;
  const equipment = await getEquipmentDetail(ctx, id);
  if (!equipment) notFound();

  const timeZone = ctx.institution.timezone;
  const canUpdate = can(ctx.membership.role, "equipment.update");
  const canCheckout = can(ctx.membership.role, "equipment.checkout");
  const canReturn = can(ctx.membership.role, "equipment.return");
  const canMaintain = can(ctx.membership.role, "equipment.maintain");
  const canReport = can(ctx.membership.role, "incident.create");
  const canResolve = can(ctx.membership.role, "incident.resolve");
  const services = canCheckout || canReport ? await listServiceOptions(ctx) : [];
  const departments = canUpdate
    ? await prisma.department.findMany({
        where: { institutionId: ctx.institution.id, isActive: true },
        orderBy: { name: "asc" },
      })
    : [];

  const openCustody = equipment.custody.find((record) => !record.returnedAt);
  const isRetired = equipment.condition === "RETIRED";

  return (
    <>
      <PageHeader
        eyebrow={`Equipment · ${equipment.assetTag}`}
        title={equipment.name}
        description={`${equipment.category}${equipment.brand ? ` · ${equipment.brand}` : ""}${equipment.model ? ` ${equipment.model}` : ""}`}
        meta={
          <>
            <StatusPill value={equipment.condition} />
            <StatusPill value={equipment.custodyStatus} />
            {equipment.isDemo ? <Badge tone="brass">Demonstration data</Badge> : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader
              title="Custody"
              description={
                openCustody
                  ? `Currently with ${openCustody.holderName ?? openCustody.checkedOutBy.displayName}.`
                  : "This item is available."
              }
            />
            <CardBody>
              {openCustody ? (
                canReturn ? (
                  <ActionForm action={returnEquipmentAction} submitLabel="Record return" size="sm" successMessage="Return recorded.">
                    <input type="hidden" name="custodyId" value={openCustody.id} />
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <Field label="Condition on return" htmlFor="conditionIn" required>
                        <Select id="conditionIn" name="conditionIn" defaultValue={equipment.condition}>
                          <option value="GOOD">Good</option>
                          <option value="FAIR">Fair</option>
                          <option value="NEEDS_REPAIR">Needs repair</option>
                          <option value="RETIRED">Retired</option>
                        </Select>
                      </Field>
                      <Field label="Return notes" htmlFor="return-notes">
                        <Input id="return-notes" name="notes" placeholder="Returned after Sunday service." />
                      </Field>
                    </div>
                  </ActionForm>
                ) : (
                  <p className="text-sm text-ink-muted">A custodian or manager must record the return.</p>
                )
              ) : canCheckout ? (
                isRetired ? (
                  <p className="rounded-lg border border-critical/30 bg-critical/5 px-3 py-2 text-sm text-critical">
                    Retired equipment cannot be checked out.
                  </p>
                ) : (
                  <details open>
                    <summary className="cursor-pointer text-sm font-medium text-forest">Check out this equipment</summary>
                    <ActionForm action={checkoutEquipmentAction} submitLabel="Check out" size="sm" compact className="mt-4" resetOnSuccess>
                      <input type="hidden" name="equipmentId" value={equipment.id} />
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <Field label="Holder name" htmlFor="holderName" required>
                          <Input id="holderName" name="holderName" placeholder="Who is taking it?" required />
                        </Field>
                        <Field label="Holder contact" htmlFor="holderContact">
                          <Input id="holderContact" name="holderContact" placeholder="Phone or email" />
                        </Field>
                        <Field label="Due back" htmlFor="dueDate">
                          <Input id="dueDate" name="dueDate" type="date" defaultValue={utcToZonedDateInput(new Date(), timeZone)} />
                        </Field>
                        <Field label="Service" htmlFor="checkout-service">
                          <Select id="checkout-service" name="serviceId" defaultValue="">
                            <option value="">Not for a specific service</option>
                            {services.map((service) => (
                              <option key={service.id} value={service.id}>
                                {formatServiceLabel(service, timeZone)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Condition out" htmlFor="conditionOut">
                          <Select id="conditionOut" name="conditionOut" defaultValue={equipment.condition}>
                            <option value="GOOD">Good</option>
                            <option value="FAIR">Fair</option>
                            <option value="NEEDS_REPAIR">Needs repair</option>
                          </Select>
                        </Field>
                        <Field label="Notes" htmlFor="checkout-notes">
                          <Input id="checkout-notes" name="notes" />
                        </Field>
                      </div>
                    </ActionForm>
                  </details>
                )
              ) : (
                <p className="text-sm text-ink-muted">You do not have permission to check out equipment.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Custody history" description="Append-only record of every hand-over." />
            {equipment.custody.length === 0 ? (
              <EmptyState title="No custody records" description="Checkout and return events will appear here." />
            ) : (
              <CardBody>
                <Timeline
                  items={equipment.custody.map((record) => ({
                    id: record.id,
                    title: `${record.holderName ?? record.checkedOutBy.displayName} · ${record.returnedAt ? "returned" : "holding"}`,
                    meta: `${formatDate(record.checkedOutAt, timeZone)}${record.returnedAt ? ` – ${formatDate(record.returnedAt, timeZone)}` : ""}`,
                    body: (
                      <span className="text-xs text-ink-muted">
                        Condition out: {record.conditionOut ?? "—"}
                        {record.conditionIn ? ` · in: ${record.conditionIn}` : ""}
                        {record.service ? ` · ${record.service.title}` : ""}
                        {record.notes ? ` · ${record.notes}` : ""}
                      </span>
                    ),
                    tone: record.returnedAt ? "default" : "brass",
                  }))}
                />
              </CardBody>
            )}
          </Card>

          <Card>
            <CardHeader title="Maintenance" description="Service history and scheduled work." />
            {equipment.maintenance.length === 0 ? (
              <EmptyState icon={<Wrench className="h-5 w-5" />} title="No maintenance records" description="Record repairs and servicing here." />
            ) : (
              <ul className="divide-y divide-line/70">
                {equipment.maintenance.map((record) => (
                  <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-ink">{record.title}</p>
                      <p className="text-xs text-ink-muted">
                        {record.performedBy ?? "Unassigned"} · {formatDate(record.performedAt ?? record.createdAt, timeZone)}
                        {record.cost ? ` · ${formatCurrency(record.cost.toString(), ctx.institution.currency)}` : ""}
                      </p>
                    </div>
                    <StatusPill value={record.status} />
                  </li>
                ))}
              </ul>
            )}
            {canMaintain ? (
              <details className="border-t border-line/70 px-5 py-3">
                <summary className="cursor-pointer text-sm font-medium text-forest">Add maintenance record</summary>
                <ActionForm action={addMaintenanceAction} submitLabel="Add record" size="sm" compact className="mt-4" resetOnSuccess>
                  <input type="hidden" name="equipmentId" value={equipment.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Title" htmlFor="maintenance-title" required className="md:col-span-2">
                      <Input id="maintenance-title" name="title" placeholder="Sensor cleaning" required />
                    </Field>
                    <Field label="Status" htmlFor="maintenance-status" required>
                      <Select id="maintenance-status" name="status" defaultValue="SCHEDULED">
                        <option value="SCHEDULED">Scheduled</option>
                        <option value="IN_PROGRESS">In progress</option>
                        <option value="COMPLETED">Completed</option>
                      </Select>
                    </Field>
                    <Field label="Performed by" htmlFor="maintenance-by">
                      <Input id="maintenance-by" name="performedBy" placeholder="Technician or vendor" />
                    </Field>
                    <Field label="Performed date" htmlFor="maintenance-date">
                      <Input id="maintenance-date" name="performedDate" type="date" />
                    </Field>
                    <Field label="Cost" htmlFor="maintenance-cost">
                      <Input id="maintenance-cost" name="cost" type="number" min={0} step="0.01" />
                    </Field>
                    <Field label="Description" htmlFor="maintenance-description" className="md:col-span-2">
                      <Textarea id="maintenance-description" name="description" />
                    </Field>
                  </div>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Incidents" description="Reported faults and their resolution." />
            {equipment.incidents.length === 0 ? (
              <EmptyState title="No incidents" description="Incident reports attached to this equipment will appear here." />
            ) : (
              <ul className="divide-y divide-line/70">
                {equipment.incidents.map((incident) => (
                  <li key={incident.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-ink">{incident.title}</p>
                      <div className="flex gap-2">
                        <StatusPill value={incident.severity} />
                        <StatusPill value={incident.status} />
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {formatDateTime(incident.occurredAt, timeZone)} · {incident.reportedBy.displayName}
                      {incident.service ? ` · ${incident.service.title}` : ""}
                    </p>
                    {incident.description ? <p className="mt-1 text-sm text-ink-muted">{incident.description}</p> : null}
                    {incident.resolutionNotes ? (
                      <p className="mt-1 text-xs text-positive">Resolution: {incident.resolutionNotes}</p>
                    ) : null}
                    {canResolve && incident.status !== "RESOLVED" ? (
                      <form action={resolveIncidentFormAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="incidentId" value={incident.id} />
                        <select name="status" defaultValue="RESOLVED" className="input h-9 w-40 text-xs">
                          <option value="INVESTIGATING">Investigating</option>
                          <option value="RESOLVED">Resolved</option>
                        </select>
                        <input name="resolutionNotes" placeholder="Resolution notes" className="input h-9 flex-1 text-xs" />
                        <button type="submit" className="h-9 rounded-lg border border-line px-3 text-xs font-medium text-forest hover:border-brass">
                          Update
                        </button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {canReport ? (
              <details className="border-t border-line/70 px-5 py-3">
                <summary className="cursor-pointer text-sm font-medium text-forest">Report an incident</summary>
                <ActionForm action={reportIncidentAction} submitLabel="Record incident" size="sm" compact className="mt-4" resetOnSuccess>
                  <input type="hidden" name="equipmentId" value={equipment.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Title" htmlFor="incident-title" required className="md:col-span-2">
                      <Input id="incident-title" name="title" required />
                    </Field>
                    <Field label="Severity" htmlFor="incident-severity" required>
                      <Select id="incident-severity" name="severity" defaultValue="MEDIUM">
                        <option value="LOW">Low</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="HIGH">High</option>
                        <option value="CRITICAL">Critical</option>
                      </Select>
                    </Field>
                    <Field label="Occurred at" htmlFor="incident-occurred">
                      <Input id="incident-occurred" name="occurredAt" type="datetime-local" />
                    </Field>
                    <Field label="Description" htmlFor="incident-description" required className="md:col-span-2">
                      <Textarea id="incident-description" name="description" required />
                    </Field>
                  </div>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Service allocations" description="Services this equipment has been allocated to." />
            {equipment.services.length === 0 ? (
              <EmptyState title="Not allocated" description="Allocate this equipment from a service page." />
            ) : (
              <ul className="divide-y divide-line/70">
                {equipment.services.map((allocation) => (
                  <li key={allocation.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <Link href={`/services/${allocation.service.id}`} className="text-sm font-medium text-ink hover:underline">
                        {allocation.service.title}
                      </Link>
                      <p className="text-xs text-ink-muted">{formatDate(allocation.service.startsAt, timeZone)}</p>
                    </div>
                    {allocation.note ? <span className="text-xs text-ink-soft">{allocation.note}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {canUpdate ? (
            <Card>
              <CardHeader title="Edit equipment record" description="Custody and history are never overwritten by edits." />
              <CardBody>
                <ActionForm action={updateEquipmentAction} submitLabel="Save changes" size="sm" variant="secondary">
                  <input type="hidden" name="equipmentId" value={equipment.id} />
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="Asset identifier" htmlFor="edit-assetTag" required>
                      <Input id="edit-assetTag" name="assetTag" defaultValue={equipment.assetTag} required />
                    </Field>
                    <Field label="Name" htmlFor="edit-name" required>
                      <Input id="edit-name" name="name" defaultValue={equipment.name} required />
                    </Field>
                    <Field label="Category" htmlFor="edit-category" required>
                      <Input id="edit-category" name="category" defaultValue={equipment.category} required />
                    </Field>
                    <Field label="Condition" htmlFor="edit-condition" required>
                      <Select id="edit-condition" name="condition" defaultValue={equipment.condition}>
                        <option value="GOOD">Good</option>
                        <option value="FAIR">Fair</option>
                        <option value="NEEDS_REPAIR">Needs repair</option>
                        <option value="RETIRED">Retired</option>
                      </Select>
                    </Field>
                    <Field label="Brand" htmlFor="edit-brand">
                      <Input id="edit-brand" name="brand" defaultValue={equipment.brand ?? ""} />
                    </Field>
                    <Field label="Model" htmlFor="edit-model">
                      <Input id="edit-model" name="model" defaultValue={equipment.model ?? ""} />
                    </Field>
                    <Field label="Serial number" htmlFor="edit-serial">
                      <Input id="edit-serial" name="serialNumber" defaultValue={equipment.serialNumber ?? ""} />
                    </Field>
                    <Field label="Department" htmlFor="edit-department">
                      <Select id="edit-department" name="departmentId" defaultValue={equipment.departmentId ?? ""}>
                        <option value="">No department</option>
                        {departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Acquired" htmlFor="edit-acquired">
                      <Input
                        id="edit-acquired"
                        name="acquiredDate"
                        type="date"
                        defaultValue={equipment.acquiredAt ? equipment.acquiredAt.toISOString().slice(0, 10) : ""}
                      />
                    </Field>
                    <Field label="Purchase value" htmlFor="edit-value">
                      <Input
                        id="edit-value"
                        name="purchaseValue"
                        type="number"
                        min={0}
                        step="0.01"
                        defaultValue={equipment.purchaseValue?.toString() ?? ""}
                      />
                    </Field>
                    <Field label="Storage location" htmlFor="edit-location">
                      <Input id="edit-location" name="storageLocation" defaultValue={equipment.storageLocation ?? ""} />
                    </Field>
                    <Field label="Notes" htmlFor="edit-notes" className="md:col-span-2">
                      <Textarea id="edit-notes" name="notes" defaultValue={equipment.notes ?? ""} />
                    </Field>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <CardBody>
              <dl className="divide-y divide-line/70">
                <KeyValue label="Asset identifier">
                  <span className="font-mono text-xs">{equipment.assetTag}</span>
                </KeyValue>
                <KeyValue label="Category">{equipment.category}</KeyValue>
                <KeyValue label="Brand / model">
                  {[equipment.brand, equipment.model].filter(Boolean).join(" ") || "—"}
                </KeyValue>
                <KeyValue label="Serial number">{equipment.serialNumber ?? "—"}</KeyValue>
                <KeyValue label="Department">{equipment.department?.name ?? "—"}</KeyValue>
                <KeyValue label="Storage">{equipment.storageLocation ?? "—"}</KeyValue>
                <KeyValue label="Acquired">
                  {equipment.acquiredAt ? formatDate(equipment.acquiredAt, timeZone) : "—"}
                </KeyValue>
                <KeyValue label="Purchase value">
                  {equipment.purchaseValue ? formatCurrency(equipment.purchaseValue.toString(), ctx.institution.currency) : "—"}
                </KeyValue>
                <KeyValue label="Notes">{equipment.notes ?? "—"}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Activity" />
            <CardBody>
              <ActivityFeed
                events={equipment.activity.map((event) => ({
                  id: event.id,
                  actorName: event.actorName,
                  action: event.action,
                  summary: event.summary,
                  createdAt: event.createdAt,
                }))}
              />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
