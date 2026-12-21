import type { Metadata } from "next";
import Link from "next/link";
import type { ArchiveCategory } from "@prisma/client";
import { Archive, Download, Plus, Search } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listArchiveYears, searchArchive } from "@/lib/domain/archive";
import { prisma } from "@/lib/db";
import { formatDate, humanize } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Institutional Archive" };

const CATEGORIES: Array<ArchiveCategory | "ALL"> = [
  "ALL",
  "SERVICE",
  "PROGRAMME",
  "SERMON_RECORDING",
  "PUBLICATION",
  "MEDIA_ASSET",
  "TECHNICAL_REPORT",
  "POLICY_MANUAL",
  "DECISION",
  "OTHER",
];

export default async function ArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; year?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "archive.read")) return <AccessDenied />;

  const params = await searchParams;
  const category = (CATEGORIES.includes(params.category as ArchiveCategory) ? params.category : "ALL") as
    | ArchiveCategory
    | "ALL";

  const [records, years, categoryCounts, totalRecords, fileCount] = await Promise.all([
    searchArchive(ctx, { q: params.q?.trim(), category, year: params.year }),
    listArchiveYears(ctx),
    prisma.archiveRecord.groupBy({
      by: ["category"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    prisma.archiveRecord.count({ where: { institutionId: ctx.institution.id } }),
    prisma.archiveRecord.count({ where: { institutionId: ctx.institution.id, storageKey: { not: null } } }),
  ]);
  const timeZone = ctx.institution.timezone;
  const hasFilters = Boolean(params.q || category !== "ALL" || params.year);

  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="Institutional Archive"
        description="The church's durable record: services, sermons, publications, technical reports, policies and decisions."
        actions={
          can(ctx.membership.role, "archive.create") ? (
            <ButtonLink href="/archive/new" variant="brass" size="sm">
              <Plus className="h-4 w-4" /> New archive record
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Archive records" value={totalRecords} hint="Durable institutional memory" />
        <StatTile label="Years covered" value={years.length} hint={years.length === 0 ? "No records" : years.length === 1 ? String(years[0]) : `${years[years.length - 1]}–${years[0]}`} />
        <StatTile label="Records with files" value={fileCount} hint="Files preserved with checksums" />
        <StatTile label="Categories in use" value={categoryCounts.length} hint="Across services, media and governance" />
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Link
          href="/archive"
          className={`rounded-full border px-3 py-1 text-xs font-medium ${
            category === "ALL" ? "border-forest bg-forest text-ivory-50" : "border-line bg-ivory-50 text-ink-muted hover:border-brass/60"
          }`}
        >
          All categories
        </Link>
        {CATEGORIES.filter((value) => value !== "ALL").map((value) => {
          const count = categoryCounts.find((row) => row.category === value)?._count._all ?? 0;
          if (count === 0 && category !== value) return null;
          return (
            <Link
              key={value}
              href={`/archive?category=${value}`}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                category === value
                  ? "border-forest bg-forest text-ivory-50"
                  : "border-line bg-ivory-50 text-ink-muted hover:border-brass/60"
              }`}
            >
              {humanize(value)} <span className="numeric text-[10px] opacity-70">{count}</span>
            </Link>
          );
        })}
      </div>

      <form method="get" className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="eyebrow mb-1.5 block">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input id="q" name="q" defaultValue={params.q ?? ""} placeholder="Title, reference code, description or tag" className="pl-9" />
          </div>
        </div>
        <div className="md:w-48">
          <label htmlFor="category" className="eyebrow mb-1.5 block">
            Category
          </label>
          <Select id="category" name="category" defaultValue={category}>
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All categories" : humanize(value)}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-32">
          <label htmlFor="year" className="eyebrow mb-1.5 block">
            Year
          </label>
          <Select id="year" name="year" defaultValue={params.year ?? ""}>
            <option value="">All years</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </Select>
        </div>
        <button
          type="submit"
          className="inline-flex h-10 items-center justify-center rounded-md bg-forest px-4 text-sm font-medium text-ivory-50 hover:bg-forest-800"
        >
          Apply
        </button>
        {hasFilters ? (
          <Link
            href="/archive"
            className="inline-flex h-10 items-center justify-center rounded-md border border-line px-3 text-sm text-ink-muted hover:border-brass/70"
          >
            Clear
          </Link>
        ) : null}
      </form>

      {records.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Archive className="h-5 w-5" />}
            title="No archive records match this view"
            description="Archive a completed service, a sermon recording, a policy or a technical report to preserve it."
            action={
              can(ctx.membership.role, "archive.create") ? (
                <ButtonLink href="/archive/new" variant="brass" size="sm">
                  Create the first record
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-line/70 overflow-hidden">
          {records.map((record) => (
            <div key={record.id} className="flex flex-col gap-2 px-5 py-4 transition-colors hover:bg-ivory-100/60 md:flex-row md:items-center">
              <div className="w-40 shrink-0">
                <Badge tone="neutral">{humanize(record.category)}</Badge>
              </div>
              <div className="min-w-0 flex-1">
                <Link href={`/archive/${record.id}`} className="font-display text-lg text-forest hover:underline hover:decoration-brass hover:underline-offset-4">
                  {record.title}
                </Link>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {formatDate(record.recordDate, timeZone)}
                  {record.referenceCode ? ` · ${record.referenceCode}` : ""}
                  {record.service ? ` · ${record.service.title}` : ""}
                  {record.mediaAsset ? ` · ${record.mediaAsset.title}` : ""}
                  {record.isDemo ? " · demonstration record" : ""}
                </p>
                <p className="mt-1 text-[11px] text-ink-soft">Filed by {record.createdBy.displayName}</p>
                {record.tags.length > 0 ? (
                  <p className="mt-1 text-[11px] text-ink-soft">{record.tags.join(" · ")}</p>
                ) : null}
              </div>
              {record.storageKey ? (
                <a
                  href={`/api/archive/${record.id}/file`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-forest underline decoration-brass underline-offset-4"
                >
                  <Download className="h-3.5 w-3.5" /> {record.filename ?? "File"}
                </a>
              ) : (
                <span className="text-xs text-ink-soft">No file attached</span>
              )}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
