# Domain 12 — Operational finance and costing

**Status:** IMPLEMENTED + TESTED on branch `feat/mediaos-finance-costing-domain-01`.
Not merged, not deployed, not accepted. A green branch is not a release.

Until this change, domain 12 of the Media OS domain list (directive deliverable 2) had no
model: `prisma/schema.prisma` carried no budget, cost or finance object and
`Institution.currency` was the only money-adjacent field. This record states what now exists,
what it guarantees, how it was measured, and what it deliberately refuses to do.

## What exists

| Layer | Artefact |
| --- | --- |
| Data | `Budget`, `BudgetLine`, `CostEntry` + `BudgetState`, `CostCategory`, `CostProvenance`, `CostEntryState` (`prisma/schema.prisma`) |
| Migration | `prisma/migrations/20261230120000_operational_finance/migration.sql` |
| Money | `src/lib/domain/money.ts` — integer minor units, parsing, summing, formatting |
| Domain | `src/lib/domain/finance.ts` — budgets, lines, cost entries, voids, variance, currency separation |
| Permissions | `finance.read`, `finance.manage` (`src/lib/auth/policy.ts`) |
| Validation | `budgetSchema`, `budgetLineSchema`, `costEntrySchema`, `costVoidSchema`, `budgetStateSchema` |
| Server actions | `src/app/actions/finance.ts` |
| Surface | `/finance` (`src/app/(app)/finance/page.tsx`), reachable from the Insight navigation group |
| Tests | `tests/unit/finance-money.test.ts` (5), `tests/integration/finance.test.ts` (19) |

## The invariants the tests bind

1. **Money is integer minor units.** Amounts are parsed from a decimal string and refused when
   they cannot be expressed exactly at two decimals — `10.005` is rejected, never rounded.
   Zero is rejected: a line or cost that does not exist is absent, not zero.
2. **A forecast is never spend.** `CostProvenance.ESTIMATE` is excluded from every actual total
   and reported as its own figure. Blending the two into one "spend" number is the failure the
   split exists to prevent, and a negative control that blends them reddens exactly the
   estimate-separation node.
3. **One currency, never summed across.** A budget fixes the institution's currency at creation;
   an entry snapshots it. An entry in another currency is *flagged* (`mixedCurrencies`) and
   excluded from totals, not converted and not added.
4. **Nothing is deleted.** A wrong entry is voided with a reason of at least ten characters,
   stays readable with its original amount, and leaves every actual total. `REVOKED`-style
   reversal of a void is not offered.
5. **No plan is not a plan of zero.** A budget with no lines reports `varianceMinor: null`; the
   surface prints "no plan" rather than a variance of zero.
6. **Cost is only recorded against an activated budget.** A draft budget's line refuses cost
   (the plan has not been approved) and a closed budget's line refuses it (the period is over).
7. **A cost cannot be incurred in the future** — a date after today is refused.
8. **Provenance is explicit.** `PRIMARY` (on the source document), `RECONSTRUCTED` (rebuilt from
   a named record; the reference is mandatory) and `ESTIMATE` are separate, and the split is
   visible on every entry.
9. **Least privilege.** `finance.read`/`finance.manage` are granted to OWNER, ADMIN and
   DEPARTMENT_LEAD only. A volunteer and a viewer are refused every finance read; a department
   lead is confined to their own department and cannot see institution-wide budgets.
10. **Tenant isolation and audit.** A budget or entry from another institution is a `404`, and
    every mutation writes an `ActivityEvent` (`finance.budget_created`, `finance.budget_activated`,
    `finance.budget_closed`, `finance.line_added`, `finance.cost_recorded`, `finance.cost_voided`)
    inside the same transaction as the change. A refused write writes no activity.

## Measured evidence

All commands run in this sandbox against a disposable `postgres:17` container
(`church_media_os_test`), with the ambient `DATABASE_URL`/`TEST_DATABASE_URL` removed so the
repository's own guard applies.

| Measurement | Command | Result |
| --- | --- | --- |
| Schema | `prisma migrate diff` (old → new schema) | 137-line migration, applied by `prisma migrate deploy` |
| Types | `npx tsc --noEmit` | exit 0 |
| Lint | `npx eslint .` | exit 0 |
| Finance tests | `npx vitest run tests/unit/finance-money.test.ts tests/integration/finance.test.ts` | **24 passed** |
| Full suite | `npx vitest run` | **220 passed** (196 before this change + 24) |
| Build | `npx next build` | success; `/finance` present in the route manifest |

**Live negative controls** (each reverted byte-identically, `sha256sum -c` → `OK`):

| Control | Planted at the definition | Result |
| --- | --- | --- |
| Estimate counted as actual | `ACTUAL_PROVENANCE` extended with `ESTIMATE` | 1 failed / 18 passed — exactly the estimate-separation node |
| Foreign currency summed | `inCurrency = entries` (no currency filter) | 2 failed / 17 passed — the currency node and the estimate node left over from the first control |

## What this domain deliberately does not do

- It does not move money. There is no payment, transfer, bank reconciliation or gateway.
- It performs no currency conversion and refuses to mix currencies.
- It does not compute tax, depreciation or accruals, and it is not a statutory ledger.
- It does not produce a procurement flow; purchase requests and suppliers belong to the
  procurement domain, not here.
- It does not write to Arkadia One. Product-to-platform integration remains read-only until the
  read-only acceptance is signed off; no adapter is extended by this change.

## What is still missing before domain 12 can be called PRESENT in the domain audit

The audit rule used for the other twelve domains is *model + server-side path + test*. All three
now exist. Two limits are recorded rather than glossed:

- the surface has no edit-in-place for a line (a line is corrected by voiding the erroneous cost
  entries and planning a new line), and
- cost entries cannot be attached to an equipment record, because domain 6's custody model was
  not extended by this slice.

Both are recorded follow-on work, not claims of completeness.
