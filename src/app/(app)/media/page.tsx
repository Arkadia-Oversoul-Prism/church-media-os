import type { Metadata } from "next";
import Link from "next/link";
import type { MediaLifecycle, MediaType } from "@prisma/client";
import { FileText, Images, Music, Plus, Radio, Search, Video } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listMedia } from "@/lib/domain/media";
import { prisma } from "@/lib/db";
import { formatDate, humanize } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";
import { LifecycleTrack, MEDIA_STAGES } from "@/components/domain/lifecycle";

export const metadata: Metadata = { title: "Media Library" };

const LIFECYCLES: Array<MediaLifecycle | "ALL"> = ["ALL", "ORIGINAL", "REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"];
const TYPES: Array<MediaType | "ALL"> = ["ALL", "PHOTO", "VIDEO", "AUDIO", "GRAPHIC", "DOCUMENT", "LIVESTREAM_RECORDING"];

const TYPE_ICONS: Record<MediaType, typeof Images> = {
  PHOTO: Images,
  VIDEO: Video,
  AUDIO: Music,
  GRAPHIC: FileText,
  DOCUMENT: FileText,
  LIVESTREAM_RECORDING: Radio,
};

export default async function MediaPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; lifecycle?: string; mediaType?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "media.read")) return <AccessDenied />;

  const params = await searchParams;
  const lifecycle = (LIFECYCLES.includes(params.lifecycle as MediaLifecycle) ? params.lifecycle : "ALL") as
    | MediaLifecycle
    | "ALL";
  const mediaType = (TYPES.includes(params.mediaType as MediaType) ? params.mediaType : "ALL") as
    | MediaType
    | "ALL";

  const [assets, lifecycleCounts, publishingCounts] = await Promise.all([
    listMedia(ctx, { q: params.q?.trim(), lifecycle, mediaType }),
    prisma.mediaAsset.groupBy({
      by: ["lifecycle"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
    prisma.mediaAsset.groupBy({
      by: ["publishingStatus"],
      where: { institutionId: ctx.institution.id },
      _count: { _all: true },
    }),
  ]);
  const timeZone = ctx.institution.timezone;
  const countOf = (key: MediaLifecycle) =>
    lifecycleCounts.find((row) => row.lifecycle === key)?._count._all ?? 0;
  const total = lifecycleCounts.reduce((sum, row) => sum + row._count._all, 0);
  const published = publishingCounts.find((row) => row.publishingStatus === "PUBLISHED")?._count._all ?? 0;
  const hasFilters = Boolean(params.q || lifecycle !== "ALL" || mediaType !== "ALL");

  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="Media Library"
        description="Originals are preserved forever. Edits create new versions; approval moves an asset through its lifecycle."
        actions={
          can(ctx.membership.role, "media.create") ? (
            <ButtonLink href="/media/new" variant="brass" size="sm">
              <Plus className="h-4 w-4" /> Register media
            </ButtonLink>
          ) : null
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Registered assets" value={total} hint="All media records" href="/media" />
        <StatTile
          label="In review"
          value={countOf("REVIEW")}
          tone={countOf("REVIEW") > 0 ? "caution" : "default"}
          hint="Awaiting an approval decision"
          href="/media?lifecycle=REVIEW"
        />
        <StatTile
          label="Approved, not published"
          value={countOf("APPROVED")}
          tone={countOf("APPROVED") > 0 ? "caution" : "default"}
          hint="Approval is not publication"
          href="/media?lifecycle=APPROVED"
        />
        <StatTile label="Published" value={published} tone="positive" hint="Recorded publication" href="/media?lifecycle=PUBLISHED" />
      </div>

      <Card className="mb-5">
        <div className="px-5 py-4">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-base text-forest">Library lifecycle</h2>
              <p className="text-xs text-ink-muted">
                Originals are never replaced. Every stage records who acted and when.
              </p>
            </div>
            <p className="numeric text-xs text-ink-soft">{total} assets</p>
          </div>
          <LifecycleTrack stages={MEDIA_STAGES} label="Media lifecycle stages" />
          <div className="mt-4 grid grid-cols-5 gap-1 border-t border-line/70 pt-3 text-center">
            {MEDIA_STAGES.map((stage) => {
              const count = countOf(stage.key as MediaLifecycle);
              return (
                <Link key={stage.key} href={`/media?lifecycle=${stage.key}`} className="group rounded-md py-1 hover:bg-ivory-100">
                  <span className="numeric block font-display text-lg leading-none text-forest">{count}</span>
                  <span className="mt-1 block text-[9px] uppercase tracking-normal text-ink-soft group-hover:text-forest sm:text-[10px] sm:tracking-wide">
                    {stage.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </Card>

      <form method="get" className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="eyebrow mb-1.5 block">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input id="q" name="q" defaultValue={params.q ?? ""} placeholder="Title, filename, description or tag" className="pl-9" />
          </div>
        </div>
        <div className="md:w-44">
          <label htmlFor="lifecycle" className="eyebrow mb-1.5 block">
            Lifecycle
          </label>
          <Select id="lifecycle" name="lifecycle" defaultValue={lifecycle}>
            {LIFECYCLES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All stages" : value.charAt(0) + value.slice(1).toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <div className="md:w-48">
          <label htmlFor="mediaType" className="eyebrow mb-1.5 block">
            Media type
          </label>
          <Select id="mediaType" name="mediaType" defaultValue={mediaType}>
            {TYPES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "All types" : humanize(value)}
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
            href="/media"
            className="inline-flex h-10 items-center justify-center rounded-md border border-line px-3 text-sm text-ink-muted hover:border-brass/70"
          >
            Clear
          </Link>
        ) : null}
      </form>

      {assets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Images className="h-5 w-5" />}
            title="No media in this view"
            description="Register the photographs, recordings and graphics produced at your services."
            action={
              can(ctx.membership.role, "media.create") ? (
                <ButtonLink href="/media/new" variant="brass" size="sm">
                  Register the first asset
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {assets.map((asset) => {
            const Icon = TYPE_ICONS[asset.mediaType];
            return (
              <Link
                key={asset.id}
                href={`/media/${asset.id}`}
                className="card group flex flex-col gap-3 p-4 transition-colors hover:border-brass/60"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-ivory-100 text-brass-700">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <StatusPill value={asset.lifecycle} />
                    {asset.isDemo ? <Badge tone="brass">Demo</Badge> : null}
                  </div>
                </div>
                <div>
                  <h3 className="font-display text-lg leading-snug text-forest group-hover:underline group-hover:decoration-brass group-hover:underline-offset-4">
                    {asset.title}
                  </h3>
                  <p className="mt-1 truncate text-xs text-ink-muted">{asset.originalFilename}</p>
                  <p className="mt-1 text-xs text-ink-soft">
                    {asset.service?.title ?? "No service"} · {formatDate(asset.eventDate ?? asset.createdAt, timeZone)}
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-1.5">
                  {asset.tags.slice(0, 3).map((tag) => (
                    <span key={tag} className="rounded-full border border-line bg-ivory-100 px-2 py-0.5 text-[11px] text-ink-muted">
                      {tag}
                    </span>
                  ))}
                  <span className="ml-auto text-[11px] text-ink-soft">
                    {asset._count.versions} {asset._count.versions === 1 ? "version" : "versions"} ·{" "}
                    {asset.uploadedBy.displayName}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
