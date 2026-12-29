# Pulse 30 — the Media OS queue composes into one head, and its adapter could not read the platform's failure code

**Programme:** Arkadia Ecosystem Integration Programme (`ARK-ECOSYSTEM-001`)
**Pulse:** 30
**Sandbox:** fresh session; no pre-cloned state inherited, all three canonical repositories re-read
from GitHub before any work
**Deliverable:** Media OS (Deliverable 2) + the Arkadia One integration contract (Deliverable 1)
**Directive section J report:** section 9 below

This record is append-only and is committed on the composition branch in `church-media-os`, which is
the branch that owns the whole Media OS queue.

---

## 1. Re-verification of pulse 29, before any work

| Claim inherited from the queue | How re-measured | Result |
| --- | --- | --- |
| Arkadia `main` = `bbf6e67a` | `git fetch` + `git rev-parse origin/main` | **confirmed** `bbf6e67a480377734d691d0b437d393d975c590b` |
| Arkadia has 12 open drafts, none merged | `gh pr list --state open` | **stale** — **13** open (#828–#840); #840 is pulse 29's own composition PR, opened after that pulse counted |
| church-media-os `main` = `f53fe438` | commits API | **confirmed** `f53fe438f4294d2d4c30e54731b13b51b871413d` |
| Media OS has 7 open drafts | `gh pr list --state open` | **confirmed** — #12–#18, all drafts |
| rhema-farm-os `main` = `241ae03c` | commits API | **confirmed** `241ae03cbc255985d68080d44a46b13ed4f5f78a` |
| rhema-farm-os has 4 open drafts | same | **confirmed** — #7, #11, #12, #13 |
| #840 (the composed Arkadia head) is green | `commits/79c8da7a/check-runs` | **confirmed** — 21 `success`, 1 `skipped` (`native-arkadia-golden-workflow`), 2 `failure` (`beta-beta-01-english`, `bundle-beta-evidence`) |

Nothing in pulse 29's record was contradicted. The two red checks on #840 are the known live external
provider failures, not properties of the tree.

---

## 2. Move selection

Directive §F ranking, applied to blockers as measured.

| Rank | Blocker | Eligible this pulse? |
| --- | --- | --- |
| 1 | Non-human caller identity, entitlement source, rate-limit policy unratified | **No** — owner decision |
| 2 | The foundation and every product slice exist only on unmerged branches | **Yes** — composition is technical; the merges stay human |
| 3 | Broken verification pipelines | No remainder found this pulse |
| 4 | Universal entity projections (project / task / approval) | Yes, but needs a design decision |
| 5 | Missing integration contracts | **Yes** — and a measured defect was found inside it (section 3) |
| 6 | Adapter runbook, platform recovery procedure | Yes |

Rank 2 was selected and carried out for Media OS, exactly as pulse 29 recommended: the seven drafts
compose into **one exact head** a human can review and merge in a single decision instead of seven.

Pulse 29 attached a condition — compose the product queues *after* the Arkadia composed head lands,
because otherwise integration evidence is tied to an unmerged platform branch. That condition does
**not** bite for the part of this move that matters, and the reason is measured rather than argued:
the platform API surface the Media OS adapter consumes (`/api/platform/v1` identity, workspaces,
installations, and the CONTRACT-02 §6 error envelope) is already on `main`, merged in #811–#827. The
adapter's declared dependency is checked against `main`'s platform code, not against #840. What #840
adds to that surface is a workspace-class field and guard repairs, neither of which this adapter reads.

While verifying that dependency the conformance oracle reported a **live defect**, which became the
second half of this move (section 3). It is rank 5 and it is in the same repository, so it does not
open a second lane.

---

## 3. The defect, measured

### 3.1 The adapter reads a failure path the platform stopped serving

Arkadia's `scripts/arkadia_adapter_conformance.py` is a static oracle that compares a product
adapter's declared platform facts against the platform's real ones. Run against the Arkadia composed
head `79c8da7a`, with the committed manifests:

```
church-media-os  conformant: false
  ERROR_ENVELOPE_PATH_UNRESOLVED: reads the failure code at ['detail', 'code'], which does not
  resolve in the platform's error envelope {"error": {"code": "PROBE", "message": "probe",
  "request_id": "REQ-PROBE"}}
rhema-farm-os    conformant: false
  (same finding)
```

CONTRACT-02 §6 fixes exactly one failure shape and `solspire/platform_contract.py::error_body`
emits it:

```json
{"error": {"code": "...", "message": "...", "request_id": "..."}}
```

`src/lib/integration/arkadia/client.ts` read the machine code at `body.detail.code`, then
`body.detail` as a string, then `body.code`. None of those is the path the platform serves, so
`platform_code` was **always `null`** on a real platform failure. The adapter still classified
failures by HTTP status, so nothing crashed — but the machine code that distinguishes two different
404s (`workspace_not_found` vs `installation_not_found`) and the platform's own correlator were both
discarded on every refusal.

This is a failure-classification defect, not a cosmetic one: CONTRACT-02 §8 item 7 forbids turning
*unavailable* or *forbidden* into an empty success, and an adapter that cannot see the platform's
code has to guess.

### 3.2 The dependency was implicit, which is why it drifted

`contract.ts` is the module that "names the values both sides agreed to". It named the contract
version, the platform path, the two headers and the installation states — but **not** the error
envelope. The adapter's dependence on §6 existed only as the control flow of a private function, so
Arkadia's manifest had to be hand-derived by reading implementation, and it was derived wrong.

---

## 4. The repair

Three files, no behaviour outside the failure path.

| Change | Detail |
| --- | --- |
| `src/lib/integration/arkadia/contract.ts` | declares `ARKADIA_ERROR_ENVELOPE_PATH = ["error","code"]` and `ARKADIA_ERROR_REQUEST_ID_PATH = ["error","request_id"]`, with §6 cited. The dependency is now stated, and Arkadia's manifest is derivable from it |
| `src/lib/integration/arkadia/client.ts` | `readErrorEnvelope` reads the declared path first, through a `readDeclaredPath` helper, so declaration and parser share one source. The pre-§6 shapes are retained **only** as a fallback, so a platform rollback degrades to a status-derived code rather than losing the code entirely. `ErrorEnvelope` now carries `requestId`, and the call site prefers the body correlator, falling back to the echoed `X-Request-Id` header |
| `tests/unit/arkadia-platform-client.test.ts` | four nodes: the §6 envelope yields both code and correlator; the legacy shape still degrades correctly; a body carrying neither shape yields `platform_code: null` rather than a fabricated one; the declared path is pinned |

The status-derived `ArkadiaFailureCode` mapping is untouched. No success path changed. No product
behaviour changed.

---

## 5. Verification

Run in this sandbox against an isolated `postgres:17` container (`sudo docker`, `--name mediaos-pg`),
with the CI workflow's own environment variables. The sandbox injects an unrelated `DATABASE_URL` and
`TEST_DATABASE_URL`; both were overridden with the CI values so no external database was touched.

| Command | Result |
| --- | --- |
| `npm ci` | **exit 0** |
| `npm run db:generate` | Prisma client v6.19.3 generated |
| `npm run typecheck` | **exit 0** |
| `npm run lint` | **exit 0** |
| `npm run db:migrate` | **exit 0** — all five migrations applied in order, including the three this queue adds (`media_reviews`, `editorial_calendar`, `distribution_records`) |
| `npm test` | **196 passed / 20 files** (was 192 before the repair; +4 = the new nodes) |
| `npm run build` | **exit 0** — compiled, 29/29 static pages |

**Composition proof, not a clean-merge claim.** The three chain heads touch **zero** files in common
(`git diff --name-only` per head, intersected: empty), so the merges are conflict-free — but that is
only a textual fact. The semantic proof is that 196 tests, typecheck, lint, all five migrations and
the production build pass on the **composed** tree, and that the review/calendar/distribution/adapter
suites run *together*.

**One honest caveat on the build.** The first `npm run build` on the composed tree failed in
`next/font` (`TypeError: Cannot read properties of null (reading '1')` in the Google Fonts loader).
It is **not** a tree defect and I did not treat it as one: a pristine `main` `f53fe438` worktree built
cleanly in the same sandbox, and the same composed tree built cleanly on re-run (and again after the
repair). It is a transient `next/font` fetch failure. Recorded because the first run's log is the one
a reader would otherwise find.

**Negative control on the repair.** Reverting only `client.ts` to its pre-repair shape and re-running
the adapter suite gives **1 failed / 27 passed** — exactly
`reads the platform's §6 failure code and correlator, not a legacy detail path`. Restoring the repair
returns **28 passed**. The other three new nodes hold on both shapes by design: two are degradation
and absence controls whose job is to prove the fallback does not over-claim.

**Cross-repository proof.** With the repaired declaration, Arkadia's oracle reports:

```
/tmp/mediaos-repaired-manifest.json: CONFORMANT        (exit 0)
```

against the same platform facts that produced `ERROR_ENVELOPE_PATH_UNRESOLVED` before the repair.

---

## 6. What is still wrong on the Arkadia side, stated so it is not mistaken for closed

`tests/fixtures/adapter_conformance/church-media-os.json` in Arkadia still declares
`"error_envelope_path": ["detail", "code"]`, and
`tests/test_platform_adapter_conformance.py::test_open_adapters_are_non_conformant_on_the_error_envelope_only`
pins that non-conformance as the expected verdict. After this repair the fixture describes an adapter
that no longer exists.

That update is deliberately **not** in this move:

- The fixture does not exist on Arkadia `main`; it was introduced by pulse 20 and lives only inside
  the open queue (#831, now carried by #840). A branch off `main` would have to re-add the file and
  would conflict with the queue.
- Editing #840's branch is not available to this pulse.

So the Arkadia-side fixture and pin update is the recorded next move, and it must land **with or
after** the queue. Until then the Arkadia oracle judges a stale declaration — it will keep reporting
Media OS as non-conformant, and that reading will be a fixture-staleness artifact rather than a
property of the adapter. The same is true of `rhema-farm-os`, whose adapter has the same defect and
was **not** repaired here (different repository, different lane).

---

## 7. Gates

| Gate | Movement |
| --- | --- |
| G1 Architecture | none — the adapter still depends on `/api/platform/v1` and nothing else |
| G2 Implementation | **advanced**: one exact Media OS head carrying the review, editorial-calendar, distribution and read-only adapter domains, and an adapter that reads the contract's actual failure envelope |
| G3 Security | **advanced**: failure classification now has the platform's machine code and correlator, which is the precondition for §8.7 ("never turn unavailable or forbidden into an empty success"). No new surface, no new credential, no write path |
| G4 Testing | **advanced**: 196 nodes on the composed tree, +4 new, with a live negative control proving the new assertion detects the pre-repair defect |
| G5 CI | **pending** — measured on the pushed head after this record; nothing is claimed green here |
| G6 Integration | **partially advanced, still open**: the adapter's *declared* dependency is now conformant against the platform (static oracle, `CONFORMANT`). No authenticated call to a running deployment was made, so the operational half of G6 is untouched |
| G7 Operational acceptance | none — no authorised identity exercised anything |
| G8 Documentation | none in this move |
| G9 Human acceptance | **OPEN** |
| G10 Commissioning | **OPEN** |

**Nothing is `DELIVERED`.** No merge occurred. This pull request is a draft.

---

## 8. Blockers, re-ranked

1. **GOVERNANCE (human).** CONTRACT-01/02 remain unratified. Every acceptance claim for Deliverables
   1–3 is gated on this. Unchanged for 30 pulses.
2. **ARCHITECTURAL (human merge).** Two composition PRs now exist — Arkadia #840 (13 drafts → 1) and
   this one (7 drafts → 1). Each converts a queue into one review. Neither can land itself.
3. **INTEGRATION CONTRACT (technical, now partly repaired).** Media OS declares the §6 envelope and
   the static oracle agrees. Outstanding: the Arkadia fixture/pin update (section 6), the identical
   defect in `rhema-farm-os`, and every operational half of G6.
4. **ENVIRONMENT (human).** Media OS Vercel Preview has no `DATABASE_URL`; every Media OS pull request
   shows a red `Vercel` check for that reason. Needs project settings access.
5. **SECURITY (human).** Non-human caller identity unselected; entitlement source unselected;
   per-operation rate-limit policy unratified.
6. **MISSING UNIVERSAL CAPABILITY.** Platform-owned project / task / approval projection.
7. **MISSING ACCEPTANCE SUITES.** No product-side negative test proves cross-tenant isolation across
   products.
8. **DOCUMENTATION / OPERATIONS.** No adapter runbook, no platform recovery procedure.

---

## 9. Directive section J report

```
PROGRAMME: Arkadia Ecosystem Integration Programme
PULSE:     30
SANDBOX:   fresh session; three canonical repositories re-read from GitHub before any work
DELIVERABLE: Media OS (Deliverable 2) + the Arkadia One integration contract (Deliverable 1)
REPOSITORY: Arkadia-Oversoul-Prism/church-media-os
BASE SHA:  f53fe438f4294d2d4c30e54731b13b51b871413d
FINAL SHA: <the commit carrying this record, on prog/pulse-30-mediaos-queue-composition-01>
BOUNDED MOVE: compose the seven open Media OS drafts into one exact head, and make the composed
              head's Arkadia adapter read the platform's actual failure envelope
IMPLEMENTATION: 3 merges onto f53fe438 (distribution-records supersedes review+calendar; the CI
              selection fix; the adapter chain). Zero file overlap between the three chain heads,
              so no conflict resolution was needed. Adapter repair: contract.ts declares the §6
              error envelope path; client.ts reads it first with the pre-§6 shapes as a fallback and
              now surfaces the body correlator; 4 new unit nodes.
TESTS:        npm ci / db:generate / typecheck / lint / db:migrate / build all exit 0
              npm test -> 196 passed / 20 files (was 192; +4 new nodes)
              negative control: pre-repair client.ts -> 1 failed / 27 passed, exactly the §6 node
              cross-repo: Arkadia adapter conformance oracle -> CONFORMANT (was
              ERROR_ENVELOPE_PATH_UNRESOLVED on ['detail','code'])
CI:        measured on the pushed head; see the PR check-runs. No gate is claimed green here.
PR:        prog/pulse-30-mediaos-queue-composition-01 -> main (draft). Supersedes #12-#18 once it
           lands.
EVIDENCE:  this file; the command outputs in section 5; the oracle verdict in section 5
GATES CLOSED: none
GATES OPEN:   G1-G10; G2, G3, G4 advanced, G6 partially advanced, G5 pending
BLOCKERS:     contract ratification (human); two composed-head merge decisions (human); the Arkadia
              adapter-conformance fixture/pin update and the identical farm-os adapter defect
              (technical, next move); Vercel Preview environment (human); non-human credential,
              entitlement source, rate-limit policy (human); universal project/task/approval
              projection (design); cross-product isolation tests; adapter runbook and recovery
              procedure
NEXT PULSE:   update Arkadia's adapter-conformance fixtures and pin for church-media-os to the
              repaired declaration, and apply the same envelope repair to rhema-farm-os -- after the
              Arkadia queue lands, because the fixture exists only inside it
AUTHORITY REQUIRED: merge of this composed head and of Arkadia #840; closing #12-#18 as superseded
              once this lands; CONTRACT-01/02 ratification and the CONTRACT-02 §15 approvals; the
              entitlement-source and unattended-credential decisions; Vercel Preview configuration;
              every deployment, production data access and commissioning act
STATUS:       COMPLETE for the bounded move. The programme is not complete, and nothing is
              DELIVERED, ACCEPTED or COMMISSIONED.
```
