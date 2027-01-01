import type { Metadata } from "next";
import Link from "next/link";
import type { DistributionRecordState, EditorialChannel } from "@prisma/client";
import { AlertTriangle, Send } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import {
  getDistributionSummary,
  listAwaitingDistribution,
  listDestinations,
  listDistributionOptions,
  listDistributionRecords,
} from "@/lib/domain/distribution";
import { dispatchStatus, listDispatchAttempts } from "@/lib/domain/distribution-dispatch";
import { formatDateTime, humanize } from "@/lib/format";
import {
  createDestinationAction,
  dispatchDistributionAction,
  recordDistributionAction,
  setDestinationStatusAction,
  withdrawDistributionAction,
} from "@/app/actions/distribution";
import { ActionForm } from "@/components/forms/action-form";
import { AccessDenied } from "@/components/domain/access-denied";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Distribution" };

const CHANNELS: Array<EditorialChannel | "ALL"> = ["ALL", "WEBSITE", "YOUTUBE", "SOCIAL", "NEWSLETTER", "BROADCAST"];
const STATES: Array<DistributionRecordState | "ALL"> = ["ALL", "RECORDED", "WITHDRAWN"];

const stateTone = (state: DistributionRecordState) => (state === "RECORDED" ? "positive" : "caution");

export default async function DistributionPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; channel?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "distribution.read")) return <AccessDenied />;

  const params = await searchParams;
  const state = (STATES.includes(params.state as DistributionRecordState) ? params.state : "ALL") as
    | DistributionRecordState
    | "ALL";
  const channel = (CHANNELS.includes(params.channel as EditorialChannel) ? params.channel : "ALL") as
    | EditorialChannel
    | "ALL";

  const [summary, destinations, options, records, awaiting, dispatch] = await Promise.all([
    getDistributionSummary(ctx),
    listDestinations(ctx),
    listDistributionOptions(ctx),
    listDistributionRecords(ctx, { state, channel }),
    listAwaitingDistribution(ctx),
    dispatchStatus(ctx),
  ]);
  const attempts = can(ctx.membership.role, "distribution.manage") ? await listDispatchAttempts(ctx) : [];
  const dispatchable = dispatch.destinations.filter((destination) => destination.state === "CONFIGURED");

  const manage = can(ctx.membership.role, "distribution.manage");
  const timeZone = ctx.institution.timezone;
  const hasFilters = state !== "ALL" || channel !== "ALL";

  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Distribution"
        description="Where approved media has been delivered. A destination with a publishing transport can be dispatched to; everything else is recorded after the fact."
        meta={
          <>
            <Badge tone={summary.dispatchAdapter === "NOT_CONFIGURED" ? "caution" : "positive"}>
              Transport: {humanize(summary.dispatchAdapter)}
            </Badge>
            <Badge tone="neutral">
              {summary.destinations.active} active of {summary.destinations.total} destinations
            </Badge>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Active destinations"
          value={summary.destinations.active}
          hint={`${summary.destinations.disabled} disabled`}
        />
        <StatTile label="Deliveries recorded" value={summary.records.recorded} tone="positive" />
        <StatTile
          label="Deliveries withdrawn"
          value={summary.records.withdrawn}
          tone={summary.records.withdrawn > 0 ? "caution" : "default"}
        />
        <StatTile
          label="Approved, not yet delivered"
          value={summary.awaitingDistribution}
          tone={summary.awaitingDistribution > 0 ? "caution" : "positive"}
          hint="Approved or published media with no delivery recorded"
        />
      </div>

      <div className="mt-4">
        <Alert tone="info">{dispatch.message}</Alert>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Destinations"
            description="The named places this institution delivers to, per channel."
          />
          <CardBody className="overflow-x-auto p-0">
            {destinations.length === 0 ? (
              <EmptyState
                icon={<Send className="h-5 w-5" />}
                title="No destinations yet"
                description="Add the channels this institution actually delivers to before recording a delivery."
              />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-5 py-3">Destination</th>
                    <th className="px-5 py-3">Channel</th>
                    <th className="px-5 py-3">External reference</th>
                    <th className="px-5 py-3">Records</th>
                    <th className="px-5 py-3">Status</th>
                    {manage ? <th className="px-5 py-3" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {destinations.map((destination) => (
                    <tr key={destination.id} className="border-b border-line/40 last:border-0">
                      <td className="px-5 py-3">
                        <p className="font-medium text-forest">{destination.name}</p>
                        {destination.notes ? <p className="text-xs text-ink-soft">{destination.notes}</p> : null}
                      </td>
                      <td className="px-5 py-3 text-ink-muted">{humanize(destination.channel)}</td>
                      <td className="px-5 py-3 text-ink-muted">
                        {destination.externalRef ?? <span className="text-ink-soft">not recorded</span>}
                      </td>
                      <td className="px-5 py-3 text-ink-muted">{destination._count.records}</td>
                      <td className="px-5 py-3">
                        <Badge tone={destination.status === "ACTIVE" ? "positive" : "muted"}>
                          {humanize(destination.status)}
                        </Badge>
                      </td>
                      {manage ? (
                        <td className="px-5 py-3">
                          <ActionForm
                            action={setDestinationStatusAction}
                            submitLabel={destination.status === "ACTIVE" ? "Disable" : "Enable"}
                            variant="secondary"
                            size="sm"
                            compact
                          >
                            <input type="hidden" name="destinationId" value={destination.id} />
                            <input
                              type="hidden"
                              name="status"
                              value={destination.status === "ACTIVE" ? "DISABLED" : "ACTIVE"}
                            />
                          </ActionForm>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Add a destination"
            description="Managers only. A destination needs no external reference."
          />
          <CardBody>
            {manage ? (
              <ActionForm
                action={createDestinationAction}
                submitLabel="Add destination"
                variant="brass"
                size="sm"
                resetOnSuccess
              >
                <Field label="Channel" htmlFor="channel" required>
                  <Select id="channel" name="channel" required defaultValue="YOUTUBE">
                    {CHANNELS.filter((value) => value !== "ALL").map((value) => (
                      <option key={value} value={value}>
                        {humanize(value)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Name" htmlFor="name" required hint="How the team refers to it, e.g. “Main channel”.">
                  <Input id="name" name="name" maxLength={120} required />
                </Field>
                <Field
                  label="External reference"
                  htmlFor="externalRef"
                  hint="The platform's own identifier, if it is known. Leave blank when it is not recorded."
                >
                  <Input id="externalRef" name="externalRef" maxLength={200} />
                </Field>
                <Field label="Notes" htmlFor="notes">
                  <Textarea id="notes" name="notes" maxLength={1000} rows={3} />
                </Field>
              </ActionForm>
            ) : (
              <p className="text-sm text-ink-muted">
                Your role can read distribution records but not change destinations.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      {manage ? (
        <Card className="mt-5">
          <CardHeader
            title="Record a delivery"
            description="Record what was delivered, to where, after it happened. The exact media version is required."
          />
          <CardBody>
            {options.destinations.length === 0 || options.assets.length === 0 ? (
              <p className="text-sm text-ink-muted">
                {options.destinations.length === 0
                  ? "Add an active destination first."
                  : "No approved media exists yet, so there is nothing that may be delivered."}
              </p>
            ) : (
              <ActionForm action={recordDistributionAction} submitLabel="Record delivery" resetOnSuccess>
                <input type="hidden" name="deliveryMode" value="MANUAL" />
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Destination" htmlFor="destinationId" required>
                    <Select id="destinationId" name="destinationId" required defaultValue="">
                      <option value="" disabled>
                        Choose a destination
                      </option>
                      {options.destinations.map((destination) => (
                        <option key={destination.id} value={destination.id}>
                          {humanize(destination.channel)} · {destination.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Media version"
                    htmlFor="versionBinding"
                    required
                    hint="Only approved or published media is listed."
                  >
                    <Select id="versionBinding" name="versionBinding" required defaultValue="">
                      <option value="" disabled>
                        Choose a version
                      </option>
                      {options.assets.map((asset) => (
                        <optgroup key={asset.id} label={`${asset.title} (${humanize(asset.lifecycle)})`}>
                          {asset.versions.map((version) => (
                            <option key={version.id} value={`${asset.id}:${version.id}`}>
                              v{version.versionNumber} · {version.filename}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Calendar entry"
                    htmlFor="editorialEntryId"
                    hint="Optional: the planned slot this delivery fulfilled."
                  >
                    <Select id="editorialEntryId" name="editorialEntryId" defaultValue="">
                      <option value="">Not linked</option>
                      {options.entries.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {humanize(entry.channel)} · {entry.title}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Evidence reference"
                    htmlFor="evidenceRef"
                    hint="Where the delivered copy can be found, if it is recorded anywhere."
                  >
                    <Input id="evidenceRef" name="evidenceRef" maxLength={500} />
                  </Field>
                </div>
                <Field label="Note" htmlFor="note">
                  <Textarea id="note" name="note" maxLength={1000} rows={2} />
                </Field>
              </ActionForm>
            )}
          </CardBody>
        </Card>
      ) : null}

      {manage ? (
        <Card className="mt-5">
          <CardHeader
            title="Dispatch a version"
            description="This system signs the approved version and transmits it. A delivery is recorded only when the destination accepts it; a refusal is logged and records nothing."
          />
          <CardBody>
            {dispatchable.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No active destination has a working publishing transport. Add a webhook destination with an endpoint and
                a signing credential before dispatching.
              </p>
            ) : options.assets.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No approved media exists yet, so there is nothing that may be dispatched.
              </p>
            ) : (
              <ActionForm action={dispatchDistributionAction} submitLabel="Dispatch" resetOnSuccess>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Destination" htmlFor="dispatchDestinationId" required>
                    <Select id="dispatchDestinationId" name="destinationId" required defaultValue="">
                      <option value="" disabled>
                        Choose a destination
                      </option>
                      {dispatchable.map((destination) => (
                        <option key={destination.id} value={destination.id}>
                          {destination.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Media version"
                    htmlFor="dispatchVersionBinding"
                    required
                    hint="Only approved or published media is listed."
                  >
                    <Select id="dispatchVersionBinding" name="versionBinding" required defaultValue="">
                      <option value="" disabled>
                        Choose a version
                      </option>
                      {options.assets.map((asset) => (
                        <optgroup key={asset.id} label={`${asset.title} (${humanize(asset.lifecycle)})`}>
                          {asset.versions.map((version) => (
                            <option key={version.id} value={`${asset.id}:${version.id}`}>
                              v{version.versionNumber} · {version.filename}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Calendar entry"
                    htmlFor="dispatchEditorialEntryId"
                    hint="Optional: the planned slot this delivery fulfils."
                  >
                    <Select id="dispatchEditorialEntryId" name="editorialEntryId" defaultValue="">
                      <option value="">Not linked</option>
                      {options.entries.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {humanize(entry.channel)} · {entry.title}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Note" htmlFor="dispatchNote">
                  <Textarea id="dispatchNote" name="note" maxLength={1000} rows={2} />
                </Field>
              </ActionForm>
            )}
          </CardBody>
        </Card>
      ) : null}

      <Card className="mt-5">
        <CardHeader
          title="Delivery records"
          description="One row per media version per destination. A re-publish needs a new version."
          action={
            <form method="get" className="flex flex-wrap items-end gap-2">
              <Select name="state" defaultValue={state} className="w-36" aria-label="Filter by state">
                {STATES.map((value) => (
                  <option key={value} value={value}>
                    {value === "ALL" ? "All states" : humanize(value)}
                  </option>
                ))}
              </Select>
              <Select name="channel" defaultValue={channel} className="w-36" aria-label="Filter by channel">
                {CHANNELS.map((value) => (
                  <option key={value} value={value}>
                    {value === "ALL" ? "All channels" : humanize(value)}
                  </option>
                ))}
              </Select>
              <Button type="submit" variant="secondary" size="sm">
                Filter
              </Button>
              {hasFilters ? (
                <Link href="/distribution" className="text-xs text-ink-muted underline">
                  Clear
                </Link>
              ) : null}
            </form>
          }
        />
        <CardBody className="overflow-x-auto p-0">
          {records.length === 0 ? (
            <EmptyState
              icon={<Send className="h-5 w-5" />}
              title={hasFilters ? "No deliveries match those filters" : "Nothing has been delivered yet"}
              description={
                hasFilters
                  ? "Clear the filters to see every recorded delivery."
                  : "Once approved media is delivered, record it here so the institution holds a history."
              }
            />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                  <th className="px-5 py-3">Delivered</th>
                  <th className="px-5 py-3">Media</th>
                  <th className="px-5 py-3">Destination</th>
                  <th className="px-5 py-3">Evidence</th>
                  <th className="px-5 py-3">State</th>
                  {manage ? <th className="px-5 py-3">Withdraw</th> : null}
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id} className="border-b border-line/40 align-top last:border-0">
                    <td className="px-5 py-3 text-ink-muted">
                      {record.deliveredAt ? formatDateTime(record.deliveredAt, timeZone) : "not recorded"}
                      <p className="text-xs text-ink-soft">by {record.recordedBy.displayName}</p>
                    </td>
                    <td className="px-5 py-3">
                      <p className="font-medium text-forest">{record.mediaAsset.title}</p>
                      <p className="text-xs text-ink-soft">
                        v{record.mediaVersion.versionNumber} · {record.mediaVersion.filename}
                        {record.editorialEntry ? ` · ${record.editorialEntry.title}` : ""}
                      </p>
                    </td>
                    <td className="px-5 py-3">
                      <p className="text-ink-muted">{record.destination.name}</p>
                      <p className="text-xs text-ink-soft">{humanize(record.destination.channel)}</p>
                    </td>
                    <td className="px-5 py-3 text-ink-muted">
                      {record.evidenceRef ? (
                        <span className="break-all">{record.evidenceRef}</span>
                      ) : (
                        <span className="text-ink-soft">not recorded</span>
                      )}
                      {record.state === "WITHDRAWN" ? (
                        <p className="mt-1 text-xs text-caution">
                          {record.withdrawalReason}
                          {record.withdrawnAt ? ` · ${formatDateTime(record.withdrawnAt, timeZone)}` : ""}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={stateTone(record.state)}>{humanize(record.state)}</Badge>
                      <p className="mt-1 text-xs text-ink-soft">{humanize(record.deliveryMode)}</p>
                    </td>
                    {manage ? (
                      <td className="px-5 py-3">
                        {record.state === "RECORDED" ? (
                          <ActionForm
                            action={withdrawDistributionAction}
                            submitLabel="Withdraw"
                            variant="danger"
                            size="sm"
                            compact
                          >
                            <input type="hidden" name="recordId" value={record.id} />
                            <Input
                              name="reason"
                              placeholder="Reason (at least 10 characters)"
                              minLength={10}
                              maxLength={1000}
                              required
                            />
                          </ActionForm>
                        ) : (
                          <span className="text-xs text-ink-soft">—</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader
          title="Approved and not yet delivered"
          description="Media that is approved or published but has no delivery recorded against any destination."
        />
        <CardBody>
          {awaiting.length === 0 ? (
            <p className="text-sm text-ink-muted">
              Every approved asset has at least one recorded delivery. That is a statement about this institution&apos;s
              own records, not proof that the content is live anywhere.
            </p>
          ) : (
            <ul className="divide-y divide-line/50 text-sm">
              {awaiting.map((asset) => (
                <li key={asset.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link
                    href={`/media/${asset.id}`}
                    className="font-medium text-forest underline-offset-2 hover:underline"
                  >
                    {asset.title}
                  </Link>
                  <span className="flex items-center gap-2 text-xs text-ink-soft">
                    <Badge tone="caution">
                      <AlertTriangle className="h-3 w-3" /> {humanize(asset.lifecycle)}
                    </Badge>
                    {formatDateTime(asset.createdAt, timeZone)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {manage ? (
        <Card className="mt-5">
          <CardHeader
            title="Dispatch attempts"
            description="Every transmission this system made, whether or not the destination accepted it."
          />
          <CardBody className="overflow-x-auto p-0">
            {attempts.length === 0 ? (
              <EmptyState
                icon={<Send className="h-5 w-5" />}
                title="Nothing has been dispatched yet"
                description="A dispatch attempt appears here once this system transmits a version itself."
              />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-5 py-3">Version</th>
                    <th className="px-5 py-3">Destination</th>
                    <th className="px-5 py-3">State</th>
                    <th className="px-5 py-3">Response</th>
                    <th className="px-5 py-3">Attempts</th>
                    <th className="px-5 py-3">Requested</th>
                  </tr>
                </thead>
                <tbody>
                  {attempts.map((attempt) => (
                    <tr key={attempt.id} className="border-b border-line/40 last:border-0">
                      <td className="px-5 py-3">
                        <p className="font-medium text-forest">{attempt.mediaAsset.title}</p>
                        <p className="text-xs text-ink-soft">
                          v{attempt.mediaVersion.versionNumber} · {attempt.mediaVersion.filename}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-ink-muted">
                        {humanize(attempt.destination.channel)} · {attempt.destination.name}
                      </td>
                      <td className="px-5 py-3">
                        <Badge
                          tone={
                            attempt.state === "SUCCEEDED"
                              ? "positive"
                              : attempt.state === "FAILED"
                                ? "caution"
                                : "neutral"
                          }
                        >
                          {humanize(attempt.state)}
                        </Badge>
                      </td>
                      <td className="px-5 py-3 text-ink-muted">
                        {attempt.state === "SUCCEEDED"
                          ? [attempt.httpStatus ? `HTTP ${attempt.httpStatus}` : null, attempt.remoteRef]
                              .filter(Boolean)
                              .join(" · ") || "accepted"
                          : attempt.errorMessage ?? "in progress"}
                      </td>
                      <td className="px-5 py-3 text-ink-muted">{attempt.attemptCount}</td>
                      <td className="px-5 py-3 text-xs text-ink-soft">
                        {formatDateTime(attempt.createdAt, timeZone)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
