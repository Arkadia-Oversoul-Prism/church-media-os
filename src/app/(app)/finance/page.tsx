import type { Metadata } from "next";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import {
  addBudgetLineAction,
  changeBudgetStateAction,
  createBudgetAction,
  recordCostEntryAction,
  voidCostEntryAction,
} from "@/app/actions/finance";
import { getBudgetSummary, getFinanceOverview } from "@/lib/domain/finance";
import { formatMinor } from "@/lib/domain/money";
import { formatDate, humanize, utcToZonedDateInput } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/misc";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Finance" };

const CATEGORIES = [
  "PRODUCTION",
  "EQUIPMENT",
  "SOFTWARE",
  "TRAVEL",
  "VENUE",
  "CONSUMABLES",
  "PROFESSIONAL_SERVICES",
  "OTHER",
] as const;

const PROVENANCES = [
  { value: "PRIMARY", label: "Primary — on the source document" },
  { value: "RECONSTRUCTED", label: "Reconstructed — rebuilt from a named record" },
  { value: "ESTIMATE", label: "Estimate — a forecast, never an actual" },
] as const;

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ budget?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "finance.read")) return <AccessDenied />;

  const params = await searchParams;
  const overview = await getFinanceOverview(ctx);
  const summary = params.budget ? await getBudgetSummary(ctx, params.budget) : null;
  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "finance.manage");
  const currency = ctx.institution.currency;
  const today = utcToZonedDateInput(new Date(), timeZone);

  return (
    <>
      <PageHeader
        eyebrow={`Operational finance · ${currency}`}
        title="Finance"
        description="Planned, actual, estimated and unbudgeted money are four separate figures. A forecast is never added to spend."
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile
          label="Planned (active)"
          value={formatMinor(overview.plannedMinor, currency)}
          hint={`${overview.activeCount} active budget${overview.activeCount === 1 ? "" : "s"}`}
        />
        <StatTile
          label="Actual spend"
          value={formatMinor(overview.actualMinor, currency)}
          hint="Primary and reconstructed entries only"
        />
        <StatTile
          label="Estimated, not spent"
          value={formatMinor(overview.estimatedMinor, currency)}
          hint="Forecasts, reported apart from actuals"
          tone="caution"
        />
        <StatTile
          label="Unbudgeted actual"
          value={formatMinor(overview.unbudgetedMinor, currency)}
          hint={`${overview.unbudgeted.length} cost${overview.unbudgeted.length === 1 ? "" : "s"} with no budget line`}
          tone={overview.unbudgetedMinor > 0 ? "caution" : "default"}
        />
      </div>

      {overview.overBudgetCount > 0 ? (
        <div className="mt-3">
          <Alert tone="error">
            {overview.overBudgetCount} active budget{overview.overBudgetCount === 1 ? " is" : "s are"} over plan.
            Variance is computed from recorded actuals only.
          </Alert>
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader
            title="Budgets"
            description="Every total is computed from persisted lines and recorded cost entries."
          />
          <CardBody className="overflow-x-auto p-0">
            {overview.budgets.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No budget recorded" description="Create a budget to plan and track cost." />
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-5 py-2.5">Budget</th>
                    <th className="px-3 py-2.5">Period</th>
                    <th className="px-3 py-2.5">State</th>
                    <th className="px-3 py-2.5 text-right">Planned</th>
                    <th className="px-3 py-2.5 text-right">Actual</th>
                    <th className="px-3 py-2.5 text-right">Estimated</th>
                    <th className="px-5 py-2.5 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.budgets.map((budget) => (
                    <tr key={budget.id} className="border-b border-line/40 last:border-0">
                      <td className="px-5 py-3">
                        <Link href={`/finance?budget=${budget.id}`} className="font-medium text-forest hover:underline">
                          {budget.name}
                        </Link>
                        <p className="text-xs text-ink-soft">
                          {budget.department?.name ?? "Whole institution"} · {budget.lineCount} line
                          {budget.lineCount === 1 ? "" : "s"}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-muted">
                        {formatDate(budget.periodStart, timeZone)} – {formatDate(budget.periodEnd, timeZone)}
                      </td>
                      <td className="px-3 py-3">
                        <StatusPill value={budget.state} />
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {budget.varianceMinor === null ? "—" : formatMinor(budget.plannedMinor, budget.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatMinor(budget.actualMinor, budget.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-muted">
                        {budget.estimatedMinor === 0 ? "—" : formatMinor(budget.estimatedMinor, budget.currency)}
                      </td>
                      <td
                        className={`px-5 py-3 text-right tabular-nums ${budget.overBudget ? "text-critical" : ""}`}
                      >
                        {budget.varianceMinor === null ? (
                          <span className="text-xs text-ink-soft">no plan</span>
                        ) : (
                          formatMinor(budget.varianceMinor, budget.currency)
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Costs with no line" description="Spend recorded outside every budget, shown apart." />
          <CardBody className="space-y-2">
            {overview.unbudgeted.length === 0 ? (
              <p className="text-sm text-ink-muted">Nothing has been recorded outside a budget line.</p>
            ) : (
              overview.unbudgeted.slice(0, 8).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start justify-between gap-3 border-b border-line/40 pb-2 last:border-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-ink">{humanize(entry.category)}</p>
                    <p className="text-xs text-ink-soft">
                      {formatDate(entry.incurredOn, timeZone)} · {humanize(entry.provenance)}
                      {entry.department ? ` · ${entry.department.name}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm tabular-nums">{formatMinor(entry.amountMinor, entry.currency)}</p>
                </div>
              ))
            )}
          </CardBody>
        </Card>
      </div>

      {canManage ? (
        <Card className="mt-4">
          <CardHeader
            title="New budget"
            description="A budget starts as a draft and must be activated before cost can be recorded against its lines."
          />
          <CardBody>
            <ActionForm action={createBudgetAction} submitLabel="Create budget" resetOnSuccess>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Name" htmlFor="name" required>
                  <Input id="name" name="name" placeholder="Q1 production budget" required />
                </Field>
                <Field label="Period start" htmlFor="periodStart" required>
                  <Input id="periodStart" name="periodStart" type="date" required />
                </Field>
                <Field label="Period end" htmlFor="periodEnd" required>
                  <Input id="periodEnd" name="periodEnd" type="date" required />
                </Field>
                <Field label="Notes" htmlFor="notes">
                  <Input id="notes" name="notes" placeholder="What this budget covers" />
                </Field>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      {summary ? (
        <>
          <Card className="mt-4">
            <CardHeader
              title={summary.budget.name}
              description={`${formatDate(summary.budget.periodStart, timeZone)} – ${formatDate(
                summary.budget.periodEnd,
                timeZone,
              )} · ${summary.budget.department?.name ?? "Whole institution"}`}
              action={
                <div className="flex items-center gap-2">
                  <StatusPill value={summary.budget.state} />
                  {canManage && summary.budget.state === "DRAFT" ? (
                    <ActionForm
                      action={changeBudgetStateAction}
                      submitLabel="Activate"
                      pendingLabel="Activating…"
                      variant="secondary"
                      size="sm"
                      compact
                    >
                      <input type="hidden" name="budgetId" value={summary.budget.id} />
                      <input type="hidden" name="state" value="ACTIVE" />
                    </ActionForm>
                  ) : null}
                  {canManage && summary.budget.state !== "CLOSED" ? (
                    <ActionForm
                      action={changeBudgetStateAction}
                      submitLabel="Close"
                      pendingLabel="Closing…"
                      variant="secondary"
                      size="sm"
                      compact
                    >
                      <input type="hidden" name="budgetId" value={summary.budget.id} />
                      <input type="hidden" name="state" value="CLOSED" />
                    </ActionForm>
                  ) : null}
                </div>
              }
            />
            <CardBody className="overflow-x-auto p-0">
              {summary.mixedCurrencies.length > 0 ? (
                <div className="px-5 py-4">
                  <Alert tone="error">
                    This budget contains entries in {summary.mixedCurrencies.join(", ")}. They are not summed; the
                    figures below would be wrong if they were.
                  </Alert>
                </div>
              ) : null}
              {summary.lines.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    title="No lines"
                    description="Nothing has been planned in this budget yet, so there is no variance to report."
                  />
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                      <th className="px-5 py-2.5">Line</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5 text-right">Planned</th>
                      <th className="px-3 py-2.5 text-right">Actual</th>
                      <th className="px-3 py-2.5 text-right">Estimated</th>
                      <th className="px-5 py-2.5 text-right">Variance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.lines.map((line) => (
                      <tr key={line.id} className="border-b border-line/40 last:border-0">
                        <td className="px-5 py-3">
                          {line.description}
                          <p className="text-xs text-ink-soft">
                            {line.entryCount} entr{line.entryCount === 1 ? "y" : "ies"}
                            {line.voidedCount > 0 ? ` · ${line.voidedCount} voided` : ""}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-xs text-ink-muted">{humanize(line.category)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatMinor(line.plannedMinor, summary.budget.currency)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatMinor(line.actualMinor, summary.budget.currency)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-ink-muted">
                          {line.estimatedMinor === 0 ? "—" : formatMinor(line.estimatedMinor, summary.budget.currency)}
                        </td>
                        <td className={`px-5 py-3 text-right tabular-nums ${line.overBudget ? "text-critical" : ""}`}>
                          {formatMinor(line.varianceMinor, summary.budget.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line text-sm font-medium">
                      <td className="px-5 py-3" colSpan={2}>
                        Total
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatMinor(summary.plannedMinor, summary.budget.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatMinor(summary.actualMinor, summary.budget.currency)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatMinor(summary.estimatedMinor, summary.budget.currency)}
                      </td>
                      <td className={`px-5 py-3 text-right tabular-nums ${summary.overBudget ? "text-critical" : ""}`}>
                        {formatMinor(summary.varianceMinor, summary.budget.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </CardBody>
          </Card>

          <div className="mt-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
            <Card>
              <CardHeader
                title="Cost entries"
                description="A voided entry stays visible and is excluded from every actual total."
              />
              <CardBody className="overflow-x-auto p-0">
                {summary.entries.length === 0 ? (
                  <div className="p-5">
                    <EmptyState title="No costs recorded" description="Nothing has been spent against this budget yet." />
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                        <th className="px-5 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Line</th>
                        <th className="px-3 py-2.5">Provenance</th>
                        <th className="px-3 py-2.5 text-right">Amount</th>
                        <th className="px-5 py-2.5 text-right">State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.entries.slice(0, 25).map((entry) => (
                        <tr
                          key={entry.id}
                          className={`border-b border-line/40 last:border-0 ${
                            entry.state === "VOIDED" ? "opacity-60" : ""
                          }`}
                        >
                          <td className="px-5 py-3 text-xs text-ink-muted">{formatDate(entry.incurredOn, timeZone)}</td>
                          <td className="px-3 py-3">
                            {entry.lineDescription ?? "No line"}
                            <p className="text-xs text-ink-soft">
                              {entry.vendor ?? "No vendor"}
                              {entry.reference ? ` · ${entry.reference}` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-xs text-ink-muted">{humanize(entry.provenance)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {formatMinor(entry.amountMinor, entry.currency)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            {entry.state === "VOIDED" ? (
                              <span className="text-xs text-critical" title={entry.voidReason ?? undefined}>
                                Voided
                              </span>
                            ) : canManage ? (
                              <div className="flex justify-end">
                                <ActionForm
                                  action={voidCostEntryAction}
                                  submitLabel="Void"
                                  pendingLabel="Voiding…"
                                  variant="danger"
                                  size="sm"
                                  compact
                                >
                                  <input type="hidden" name="entryId" value={entry.id} />
                                  <Input
                                    name="reason"
                                    placeholder="Reason (10+)"
                                    className="h-7 w-36 text-xs"
                                    required
                                    minLength={10}
                                  />
                                </ActionForm>
                              </div>
                            ) : (
                              <StatusPill value="RECORDED" />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardBody>
            </Card>

            {canManage ? (
              <div className="space-y-4">
                <Card>
                  <CardHeader title="Plan a line" description="A line states what the institution intends to spend." />
                  <CardBody>
                    <ActionForm action={addBudgetLineAction} submitLabel="Add line" resetOnSuccess compact>
                      <input type="hidden" name="budgetId" value={summary.budget.id} />
                      <Field label="Description" htmlFor="description" required>
                        <Input id="description" name="description" required />
                      </Field>
                      <Field label="Category" htmlFor="lineCategory" required>
                        <Select id="lineCategory" name="category" required>
                          {CATEGORIES.map((category) => (
                            <option key={category} value={category}>
                              {humanize(category)}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Planned amount" htmlFor="plannedAmount" required hint="Two decimals at most.">
                        <Input
                          id="plannedAmount"
                          name="plannedAmount"
                          inputMode="decimal"
                          placeholder="25000.00"
                          required
                        />
                      </Field>
                    </ActionForm>
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader
                    title="Record a cost"
                    description="Only an activated budget accepts a cost against its lines."
                  />
                  <CardBody>
                    <ActionForm action={recordCostEntryAction} submitLabel="Record cost" resetOnSuccess compact>
                      <Field label="Budget line" htmlFor="budgetLineId">
                        <Select id="budgetLineId" name="budgetLineId" defaultValue="">
                          <option value="">No line (unbudgeted)</option>
                          {summary.lines.map((line) => (
                            <option key={line.id} value={line.id}>
                              {line.description}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Amount" htmlFor="amount" required>
                        <Input id="amount" name="amount" inputMode="decimal" placeholder="1250.00" required />
                      </Field>
                      <Field label="Incurred on" htmlFor="incurredOn" required>
                        <Input
                          id="incurredOn"
                          name="incurredOn"
                          type="date"
                          max={today}
                          defaultValue={today}
                          required
                        />
                      </Field>
                      <Field label="Provenance" htmlFor="provenance" required>
                        <Select id="provenance" name="provenance" required defaultValue="PRIMARY">
                          {PROVENANCES.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Vendor" htmlFor="vendor">
                        <Input id="vendor" name="vendor" />
                      </Field>
                      <Field label="Reference" htmlFor="reference" hint="Required when the cost is reconstructed.">
                        <Input id="reference" name="reference" />
                      </Field>
                      <Field label="Note" htmlFor="note">
                        <Textarea id="note" name="note" />
                      </Field>
                    </ActionForm>
                  </CardBody>
                </Card>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      <Card className="mt-4">
        <CardHeader title="What this surface does not measure" />
        <CardBody className="space-y-1.5 text-sm text-ink-muted">
          <p>It does not transmit, pay, receive or reconcile money with any bank, gateway or ledger.</p>
          <p>It holds one currency per institution and refuses to sum across currencies; it performs no conversion.</p>
          <p>It does not compute tax, depreciation or accrual accounting, and it is not a statutory financial record.</p>
          <p>An estimate is never counted as spend, and a budget with no lines reports “no plan” rather than zero.</p>
        </CardBody>
      </Card>

      <div className="mt-4 flex items-center gap-2 text-xs text-ink-soft">
        <Wallet className="h-3.5 w-3.5" />
        Amounts are stored as integer minor units. A void keeps the original entry.
      </div>
    </>
  );
}
