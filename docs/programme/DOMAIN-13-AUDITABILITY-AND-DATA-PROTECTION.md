# Domain 13 — Auditability and data protection

**Status:** IMPLEMENTED + TESTED on branch `feat/mediaos-data-protection-domain-01`.
Not merged, not deployed, not accepted. A green branch is not a release.

Domain 13 of the Media OS domain list (directive deliverable 2, item 13) was audited at `f53fe438`
as **PRESENT (audit), PARTIAL (protection)**: `ActivityEvent` plus `src/lib/activity.ts` wrote an
accountability record inside the same transaction as every mutation, and `canViewContactDetails`
restricted contact data by role — but there was **no retention policy, no export and no erasure**.
`grep -rin "retention\|erasure\|anonymi" src/` returned nothing at `586bfa4`, the branch this record
was written on.

This record states what now exists, what it guarantees, how it was measured, and what it refuses to
do.

## The design problem, stated plainly

This product's whole accountability model is append-only: nothing is hard-deleted, and every
mutation writes an `ActivityEvent` in the same transaction. A person's right to erasure pulls in the
opposite direction — the row that proves what happened names the person who did it.

The resolution is **redaction to a non-identifying tombstone, never row deletion**:

* the `User` row survives (its id is referenced by the audit trail, media uploads, custody events
  and cost entries), but `email`, `firebaseUid` and `displayName` are replaced with non-identifying
  values;
* `ActivityEvent.actorName` is replaced, and **the event itself survives**, so the chain of
  accountability is intact;
* the person's `Membership` is `SUSPENDED`, so erasure removes authority as well as identity;
* the erasure writes its own audit event, and that event records *counts*, never the values removed.

A second-order risk this creates is the one worth guarding hardest: an audit record that helpfully
quotes the erased email would undo the erasure and then publish it. A test asserts the erasure's own
`ActivityEvent` does not contain the erased address, name or phone number, and a negative control
that re-introduces the address into that event's metadata reddens exactly that node.

## What exists

| Layer | Artefact |
| --- | --- |
| Data | `RetentionPolicy`, `DataSubjectRequest`, `RedactionEntry` + `RetentionClass`, `DataSubjectRequestKind`, `DataSubjectRequestState` (`prisma/schema.prisma`) |
| Migration | `prisma/migrations/20261230051201_data_protection/migration.sql` — additive only: three `CREATE TABLE`, five `CREATE INDEX`/`CREATE UNIQUE INDEX`, eight `ADD CONSTRAINT`. No `DROP`, no `ALTER COLUMN`, no `DELETE`, no `RENAME` |
| Domain | `src/lib/domain/data-protection.ts` — retention reading, redaction planning, request lifecycle, export assembly, erasure execution |
| Permissions | `data.protection.read`, `data.protection.manage` (`src/lib/auth/policy.ts`), granted to OWNER and ADMIN only |
| Validation | `retentionPolicySchema`, `dataSubjectRequestSchema`, `dataSubjectDecisionSchema`, `completeDataSubjectRequestSchema` (`src/lib/validation/schemas.ts`) |
| Server actions | `src/app/actions/data-protection.ts` |
| Surface | `/data-protection` (`src/app/(app)/data-protection/page.tsx`), reachable from the Insight navigation group |
| Tests | `tests/unit/data-protection-retention.test.ts` (16), `tests/integration/data-protection.test.ts` (21) |

## The invariants the tests bind

1. **An undeclared retention class is neither "kept forever" nor "overdue".** `readRetention(undefined, age)`
   returns `basis: "UNDECLARED"` with `dueForReview: null`. Both `true` and `false` would be claims the
   institution never made.
2. **An unresolvable record age is not age zero.** A declared class whose oldest record has no resolvable
   timestamp returns `dueForReview: null` with `reason: "AGE_UNKNOWN"`, and is counted separately
   (`ageUnknownCount`) from an overdue one.
3. **"Nothing overdue" and "nothing assessed" are different facts.** `RetentionSummary` carries both
   `dueForReviewCount` and `assessedCount`; on a fresh institution both are `0` and `undeclaredCount`
   is `4`.
4. **Zero days is refused at validation.** A retention policy of `0` is a deletion policy wearing a
   retention label, so `retentionPolicySchema` requires at least one day.
5. **Retention deletes nothing.** Reading it produces a review queue. No code path in this domain
   removes a record; the cap on display is `take: 50` on the request list, not a destructive sweep.
6. **Erasure preserves the accountability record.** Rows survive; contact fields are redacted; the
   activity count after an erasure is *greater* than before, because the erasure itself is audited.
7. **The erasure's own audit event re-introduces nothing.** It carries `redactedFields` and
   `membershipsSuspended` counts only.
8. **The redaction ledger records presence, never value.** Each `RedactionEntry` carries
   `priorPresence: "PRESENT" | "ALREADY_ABSENT"` — "did this field hold something" — and the tests
   assert the serialised ledger contains none of the erased values.
9. **The ledger names the exact rows.** One entry per redacted field per row, including one per
   redacted `ActivityEvent`, so a later reader can reconstruct which records changed.
10. **Erasure removes authority.** Every `ACTIVE` membership is `SUSPENDED` in the same transaction,
    and the volunteer profile is deactivated.
11. **The last active owner cannot be erased.** Erasing them would leave the institution without an
    accountable person; the attempt is a `409`.
12. **A completed request is terminal.** A second `executeErasure` on the same request is a `409`.
13. **Erasure is a human decision.** A request cannot be executed before it is approved; a refusal
    requires a recorded reason of at least ten characters; a member cannot erase themselves.
14. **A subject may ask for their own export.** `EXPORT` self-service is allowed without
    `data.protection.manage`; asking about someone else, or erasing oneself, is refused.
15. **Tenant isolation.** A foreign institution's request is `404`, not `403` — the same concealment
    convention the rest of this product uses. Another institution's request list and subject list are
    empty, not filtered.

## How it was measured

```
npx prisma validate                      -> "The schema at prisma/schema.prisma is valid"
npm run db:migrate (isolated postgres 17) -> all migrations applied, including 20261230051201_data_protection
npx tsc --noEmit                          -> clean
npm run lint                              -> clean
npm test                                  -> Test Files 24 passed (24), Tests 257 passed (257)
npm run build                             -> EXIT=0, route listed as "ƒ /data-protection"
```

Baseline attribution, measured in the same environment on the same tree by excluding this change's
two test files: `22 passed (22)` files and `220 passed (220)` tests. The delta is **+2 files / +37
tests**, which is exactly the 16 unit plus 21 integration nodes this change adds. The passed count
was not inferred from a total.

### Negative controls

Each control mutates the production module, runs the suite, and is then restored byte-identically
(`git diff --stat` empty).

| Control | Mutation | Observed |
| --- | --- | --- |
| A | sole-owner guard `owners <= 1` → `owners <= 0` | `1 failed | 20 passed (21)` — exactly `refuses to erase the last active owner` |
| B | erasure audit metadata gains `subjectEmail: user.email` | `1 failed | 20 passed (21)` — exactly `keeps the rows, removes the identity, suspends the authority and audits the act` |
| C | undeclared class scored `dueForReview: false` | `3 failed | 13 passed (16)` — the undeclared verdict, the due-vs-assessed distinction, and the age-unknown separation |

Control B is the important one: it proves the "does not re-introduce the erased value" assertion is
a real detector rather than a statement that happens to be true.

## What this deliberately does not do

* **No automatic destruction.** Passing a retention window marks a class *eligible for human
  review*. Scheduling a sweep is a separate decision and would need its own approval surface.
* **No cross-institution erasure.** The export and the erasure cover the records this institution
  holds. Another institution's copy is out of reach and the export says so in `limitations`.
* **No free-text search for the person.** Notes written about a person by somebody else are not
  searched and not redacted; the export states this as a limitation rather than implying coverage.
* **No self-service status view.** A member can raise their own export, but cannot yet read its
  status or download it; the completion path is administrator-only. Recorded as follow-on work.
* **No retention on `MediaAsset` binaries.** `MEDIA_METADATA` measures the metadata rows; object
  storage lifecycle rules are a deployment concern and are unmeasured here.

## What this record cannot claim

Domain 13 is **IMPLEMENTED** and **TESTED** on an unmerged branch. It is not `ACCEPTED`, not
`DELIVERED` and not `COMMISSIONED`. The branch is based on `#20`'s head (`c7b34c56`), because
`main` does not typecheck; merge order is `#20` → `#21` → this branch. A green branch is not a
repaired pipeline and not an acceptance.
