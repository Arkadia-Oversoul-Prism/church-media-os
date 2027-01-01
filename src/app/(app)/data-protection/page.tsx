import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import {
  completeExportRequestAction,
  decideDataSubjectRequestAction,
  declareRetentionPolicyAction,
  executeErasureAction,
  openDataSubjectRequestAction,
} from "@/app/actions/data-protection";
import { getDataProtectionOverview, listEligibleSubjects } from "@/lib/domain/data-protection";
import { formatDate, humanize } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/misc";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Data protection" };

const RETENTION_CLASSES = ["ACTIVITY_AUDIT", "MEDIA_METADATA", "PERSON_CONTACT", "INCIDENT_REPORT"] as const;

export default async function DataProtectionPage() {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "data.protection.read")) return <AccessDenied />;

  const canManage = can(ctx.membership.role, "data.protection.manage");
  const overview = await getDataProtectionOverview(ctx);
  const subjects = canManage ? await listEligibleSubjects(ctx) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Domain 13
          </span>
        }
        title="Data protection"
        description="Retention windows this institution has declared, and the requests people have made about their own data."
      />

      <Alert tone="info">
        Erasing a person removes their identity and their authority. It does not delete the accountability
        record: rows survive, contact fields are redacted, and the audit trail continues to record when the
        erasure happened and who performed it.
      </Alert>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Undeclared classes"
          value={overview.retention.undeclaredCount}
          hint="No policy is not a policy of zero"
          tone={overview.retention.undeclaredCount > 0 ? "caution" : "positive"}
        />
        <StatTile label="Past retention" value={overview.retention.dueForReviewCount} hint="Eligible for human review" />
        <StatTile
          label="Assessed classes"
          value={overview.retention.assessedCount}
          hint="Zero due and zero assessed are different facts"
        />
        <StatTile label="Redacted fields" value={overview.redactionCount} hint="Recorded, never the value removed" />
      </div>

      <Card>
        <CardHeader
          title="Retention windows"
          description="Read against the oldest surviving record in each class. Nothing is deleted automatically."
        />
        <CardBody className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-muted">
                  <th className="py-2 pr-4">Class</th>
                  <th className="py-2 pr-4">Basis</th>
                  <th className="py-2 pr-4">Window</th>
                  <th className="py-2 pr-4">Records</th>
                  <th className="py-2">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {overview.retention.rows.map((row) => (
                  <tr key={row.retentionClass} className="border-b border-line/40 last:border-0">
                    <td className="py-2 pr-4 font-medium text-ink">{humanize(row.retentionClass)}</td>
                    <td className="py-2 pr-4 text-ink-muted">{row.basis === "DECLARED" ? "Declared" : "Undeclared"}</td>
                    <td className="py-2 pr-4 text-ink-muted">{row.retainDays === null ? "—" : `${row.retainDays} days`}</td>
                    <td className="py-2 pr-4 text-ink-muted">{row.recordCount}</td>
                    <td className="py-2 text-ink-muted">
                      {row.dueForReview === null
                        ? row.reason === "AGE_UNKNOWN"
                          ? "Age unknown"
                          : "Not declared"
                        : row.dueForReview
                          ? "Past retention"
                          : "Within retention"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canManage ? (
            <ActionForm action={declareRetentionPolicyAction} submitLabel="Declare policy" variant="secondary" compact>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Record class" htmlFor="retentionClass" required>
                  <Select id="retentionClass" name="retentionClass" defaultValue="ACTIVITY_AUDIT">
                    {RETENTION_CLASSES.map((retentionClass) => (
                      <option key={retentionClass} value={retentionClass}>
                        {humanize(retentionClass)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Retain for (days)"
                  htmlFor="retainDays"
                  required
                  hint="At least one day. Zero would be a deletion policy."
                >
                  <Input id="retainDays" name="retainDays" type="number" min={1} max={3650} defaultValue={365} />
                </Field>
                <Field label="Basis" htmlFor="basis" required hint="Why this window applies. Recorded verbatim.">
                  <Input id="basis" name="basis" placeholder="Institutional accountability minimum" />
                </Field>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Requests"
          description="A request is a human decision. An export can be raised by the person themselves; an erasure needs an administrator."
        />
        <CardBody className="space-y-4">
          {overview.requests.length === 0 ? (
            <EmptyState title="No requests" description="Nothing has been asked of this institution yet." />
          ) : (
            <ul className="space-y-3">
              {overview.requests.map((request) => (
                <li key={request.id} className="rounded-lg border border-line/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">
                        {humanize(request.kind)} — {request.subject.displayName}
                      </p>
                      <p className="text-xs text-ink-muted">
                        Raised {formatDate(request.createdAt, ctx.institution.timezone)}
                        {request.completedAt
                          ? ` · completed ${formatDate(request.completedAt, ctx.institution.timezone)}`
                          : ""}
                      </p>
                      {request.reason ? <p className="mt-1 text-xs text-ink-soft">{request.reason}</p> : null}
                      {request.decisionNote ? (
                        <p className="mt-1 text-xs text-ink-soft">Decision note: {request.decisionNote}</p>
                      ) : null}
                    </div>
                    <StatusPill value={request.state} />
                  </div>

                  {canManage && request.state === "RECEIVED" ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <ActionForm
                        action={decideDataSubjectRequestAction}
                        submitLabel="Approve"
                        variant="secondary"
                        size="sm"
                        compact
                      >
                        <input type="hidden" name="requestId" value={request.id} />
                        <input type="hidden" name="decision" value="APPROVE" />
                      </ActionForm>
                      <ActionForm
                        action={decideDataSubjectRequestAction}
                        submitLabel="Refuse"
                        variant="danger"
                        size="sm"
                        compact
                      >
                        <input type="hidden" name="requestId" value={request.id} />
                        <input type="hidden" name="decision" value="REFUSE" />
                        <Field
                          label="Reason for refusal"
                          htmlFor={`note-${request.id}`}
                          required
                          hint="At least ten characters. Recorded."
                        >
                          <Textarea id={`note-${request.id}`} name="note" rows={2} />
                        </Field>
                      </ActionForm>
                    </div>
                  ) : null}

                  {canManage && request.state === "APPROVED" ? (
                    <div className="mt-3">
                      {request.kind === "EXPORT" ? (
                        <ActionForm action={completeExportRequestAction} submitLabel="Complete export" size="sm" compact>
                          <input type="hidden" name="requestId" value={request.id} />
                        </ActionForm>
                      ) : (
                        <ActionForm
                          action={executeErasureAction}
                          submitLabel="Execute erasure"
                          variant="danger"
                          size="sm"
                          compact
                        >
                          <input type="hidden" name="requestId" value={request.id} />
                        </ActionForm>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canManage ? (
            <ActionForm action={openDataSubjectRequestAction} submitLabel="Record request" variant="secondary" compact>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Member" htmlFor="subjectUserId" required>
                  <Select id="subjectUserId" name="subjectUserId" defaultValue="">
                    <option value="" disabled>
                      Choose a member
                    </option>
                    {subjects.map((subject) => (
                      <option key={subject.userId} value={subject.userId}>
                        {subject.displayName} — {humanize(subject.role)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Kind" htmlFor="kind" required>
                  <Select id="kind" name="kind" defaultValue="EXPORT">
                    <option value="EXPORT">Export</option>
                    <option value="ERASURE">Erasure</option>
                  </Select>
                </Field>
                <Field label="Reason" htmlFor="reason" hint="Required for an erasure: at least ten characters.">
                  <Input id="reason" name="reason" placeholder="Subject asked the institution to act" />
                </Field>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
