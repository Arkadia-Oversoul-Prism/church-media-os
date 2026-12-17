import type { Metadata } from "next";
import Link from "next/link";
import type { CustodyStatus, EquipmentCondition } from "@prisma/client";
import { Plus, Search, Video } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { listEquipment } from "@/lib/domain/equipment";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Equipment" };

const CONDITIONS: Array<EquipmentCondition | "ALL"> = ["ALL", "GOOD", "FAIR", "NEEDS_REPAIR", "RETIRED"];
const CUSTODY: Array<CustodyStatus | "ALL"> = ["ALL", "AVAILABLE", "CHECKED_OUT"];

export default async function EquipmentPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; condition?: string; custody?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "equipment.read")) return <AccessDenied />;

  const params = await searchParams;
  const condition = (CONDITIONS.includes(params.condition as EquipmentCondition) ? params.condition : "ALL") as
    | EquipmentCondition
    | "ALL";
  const custody = (CUSTODY.includes(params.custody as CustodyStatus) ? params.custody : "ALL") as
    | CustodyStatus
    | "ALL";

  const [equipment, conditionCounts] = await Promise.all([
    listEquipment(ctx, { q: params.q?.trim(), condition, custody }),
    prisma.equipment.groupBy({
      by: ["condition"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
  ]);

  const countOf = (key: EquipmentCondition) =>
    conditionCounts.find((row) => row.condition === key)?._count._all ?? 0;
  const checkedOut = equipment.filter((item) => item.custodyStatus === "CHECKED_OUT").length;

  return (
    <>
      <PageHeader
        eyebrow="Equipment stewardship"
        title="Equipment"
        description="Every camera, console and cable the department is responsible for, with its custody, maintenance and incident history."
        actions={
          can(ctx.membership.role, "equipment.create") ? (
            <ButtonLink href="/equipment/new" variant="gold" size="sm">
              <Plus className="h-4 w-4" /> Register equipment
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile label="In service" value={countOf("GOOD") + countOf("FAIR")} hint="Good or fair condition" />
        <StatTile label="Needs repair" value={countOf("NEEDS_REPAIR")} tone={countOf("NEEDS_REPAIR") > 0 ? "critical" : "default"} />
        <StatTile label="Retired" value={countOf("RETIRED")} />
        <StatTile label="Checked out" value={checkedOut} hint="Currently in someone's custody" />
        <StatTile label="Total records" value={equipment.length} hint={condition === "ALL" && custody === "ALL" ? "All equipment" : "Matching filters"} />
      </div>

      <form method="get" className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="eyebrow mb-1.5 block">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input id="q" name="q" defaultValue={params.q ?? ""} placeholder="Name, asset tag, serial or brand" className="pl-9" />
          </div>
        </div>
        <div className="md:w-40">
          <label htmlFor="condition" className="eyebrow mb-1.5 block">
            Condition
          </label>
          <Select id="condition" name="condition" defaultValue={condition}>
            {CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All conditions" : value.replaceAll("_", " ").toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-40">
          <label htmlFor="custody" className="eyebrow mb-1.5 block">
            Custody
          </label>
          <Select id="custody" name="custody" defaultValue={custody}>
            {CUSTODY.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All custody" : value.replaceAll("_", " ").toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <button
          type="submit"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-midnight px-4 text-sm font-medium text-ivory-50 hover:bg-midnight-800"
        >
          Apply
        </button>
      </form>

      {equipment.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Video className="h-5 w-5" />}
            title="No equipment records"
            description="Register cameras, audio desks, computers and streaming gear so custody and maintenance are tracked."
            action={
              can(ctx.membership.role, "equipment.create") ? (
                <ButtonLink href="/equipment/new" variant="gold" size="sm">
                  Register the first item
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-line/70 overflow-hidden">
          {equipment.map((item) => {
            const openCustody = item.custody[0];
            return (
              <Link
                key={item.id}
                href={`/equipment/${item.id}`}
                className="group flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-ivory-100/60 md:flex-row md:items-center"
              >
                <div className="w-28 shrink-0">
                  <span className="rounded-md border border-line bg-ivory-100 px-2 py-1 font-mono text-[11px] text-ink-muted">
                    {item.assetTag}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg text-midnight group-hover:underline group-hover:decoration-gold group-hover:underline-offset-4">
                      {item.name}
                    </h3>
                    {item.isDemo ? <Badge tone="gold">Demo</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {item.category}
                    {item.brand ? ` · ${item.brand}` : ""}
                    {item.model ? ` ${item.model}` : ""}
                    {item.serialNumber ? ` · SN ${item.serialNumber}` : ""}
                    {item.department ? ` · ${item.department.name}` : ""}
                  </p>
                  {openCustody ? (
                    <p className="mt-1 text-xs text-info">
                      With {openCustody.holderName ?? openCustody.checkedOutBy.displayName}
                      {openCustody.service ? ` · ${openCustody.service.title}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusPill value={item.condition} />
                  <StatusPill value={item.custodyStatus} />
                </div>
              </Link>
            );
          })}
        </Card>
      )}

      <Card className="mt-6">
        <CardBody className="text-xs text-ink-muted">
          Custody history is never overwritten: checking equipment out and back in appends a record instead of editing
          the previous one.
        </CardBody>
      </Card>
    </>
  );
}
