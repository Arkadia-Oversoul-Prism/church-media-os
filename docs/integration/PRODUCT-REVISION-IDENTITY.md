# Product revision identity — `GET /api/version`

Read-only, unauthenticated probe that reports **which commit this running process
was built from**. It exists so that a deployed Media OS can be *identified*
rather than assumed.

## Why it exists

`GET /api/health` reports liveness, the application name and database
reachability. None of those bind the process to a source revision. Before this
probe, no observation of a deployed Media OS could say which commit was serving,
so every claim of the form "production runs revision X" was unprovable and the
programme's integration gate (G6) and commissioning gate (G10) could not be
closed for this product by any amount of work.

The Arkadia platform already publishes `GET /api/version`
(`arkadia.version/v1`, `kernel/revision_identity.py`). This is the product-side
equivalent, and it reuses that module's semantics exactly so the platform and its
products cannot disagree about what "absent" means.

## Contract

```
GET /api/version
200 application/json
Cache-Control: no-store, max-age=0
X-Robots-Tag: noindex, nofollow
```

```json
{
  "schema": "arkadia.product.version/v1",
  "service": "church-media-os",
  "product_id": "church-media-os",
  "read_only": true,
  "source_revision": "c49f6e6dd1e72d6aa4fa59670efc06942353ed4e",
  "revision_source": "RENDER_GIT_COMMIT",
  "revision_conflict": false,
  "revision_sources": {
    "CHURCH_MEDIA_OS_SOURCE_REVISION": { "classification": "absent", "value": null, "description": "absent (no value supplied)" },
    "RENDER_GIT_COMMIT": { "classification": "revision", "value": "c49f6e6dd1e72d6aa4fa59670efc06942353ed4e", "description": "valid revision identifier" }
  },
  "metadata_present": true,
  "verification_note": "Revision metadata is necessary evidence of source-to-runtime consistency; it is not proof of correct application behaviour and is not deployment acceptance."
}
```

### Revision sources, in precedence order

| Variable | Typical origin |
| --- | --- |
| `CHURCH_MEDIA_OS_SOURCE_REVISION` | baked at build time |
| `RENDER_GIT_COMMIT` | injected by Render (`render.yaml`) |
| `VERCEL_GIT_COMMIT_SHA` | injected by Vercel |
| `GIT_COMMIT`, `GIT_SHA`, `SOURCE_VERSION` | operator-supplied |

The first entry that yields a **valid** revision wins. Precedence is not
authority: several provider variables are consulted because the probe must report
the truth wherever the process actually runs, and the presence of a variable here
grants no deployment any canonical standing.

### Classification

| Class | Meaning | Echoed as `value`? |
| --- | --- | --- |
| `revision` | 7–40 hexadecimal characters (a Git object name or abbreviation) | yes, normalized |
| `absent` | nothing supplied (empty or whitespace only) | no |
| `placeholder` | an explicit "no value" token: `unknown`, `none`, `null`, `n/a`, `na`, `nil`, `not available`, `unset`, `undefined`, `-`, `--`, `?`, `tbd`, `placeholder` | no |
| `invalid` | anything else — a tag, a branch name, a truncated (<7) or padded (>40) value, non-hex | no |

`source_revision` is the normalized revision, or the literal `unknown`.
`metadata_present` is `true` **only** when a genuine revision was found. The
placeholder set *is* the definition of absence: widening it is a contract change,
not a convenience.

`revision_conflict` is `true` only when `CHURCH_MEDIA_OS_SOURCE_REVISION` and
`RENDER_GIT_COMMIT` are **both** valid and **differ** — one of them then describes
a revision that was not built.

### Deliberate properties

- **No database read.** Revision identity must stay answerable while the
  application is degraded; a probe that fails when PostgreSQL is down cannot tell
  "wrong revision" from "database down". Guarded structurally by a test.
- **Always `200`.** An absent revision is a valid *report*, not a server error. A
  non-200 would make an observability query look like an outage.
- **No secret surface.** Only the six allowlisted variables above are read. Nothing
  dumps the environment, so no credential, token or arbitrary configuration can
  leak. Guarded structurally by a test.

## Operator procedure

```bash
# Which revision is this deployment serving?
curl -s https://<media-os-host>/api/version | jq '.source_revision, .revision_source, .metadata_present'
```

- `metadata_present: false` means the deployment was built **without** revision
  metadata. That is a deployment-configuration defect, not an application defect:
  set the provider's commit variable (Render injects `RENDER_GIT_COMMIT`
  automatically) and redeploy.
- `revision_conflict: true` means a baked revision and the provider's commit
  disagree. Treat the deployment as unidentified until they agree.
- `classification: "invalid"` with a branch or tag name in the source means a
  human pointed the variable at a moving ref. Point it at a commit SHA.

`scripts/smoke.mjs` asserts `metadata_present === true` and fails the run
otherwise, so a deployment that cannot name its commit fails its own smoke check.

## What this does **not** prove

Reporting a revision is **necessary** evidence of source-to-runtime consistency.
It is **not** proof that the application functions correctly, and it is **not**
product acceptance. A matching revision plus a green suite is still not a
commissioning. Acceptance remains human.

## Enforcement

- `tests/unit/revision-identity.test.ts` — classification, resolution, precedence,
  conflict detection, the route itself, three negative controls against the naive
  probe this replaces, and the two structural boundaries.
- `tests/unit/ci-workflow.test.ts` — the CI job serves the built artefact and runs
  the smoke script, supplying `RENDER_GIT_COMMIT` from `github.sha`, after the
  production build.
- `.github/workflows/ci.yml` — the step that does it.

## Next consumer

`Arkadia-Oversoul-Prism/Arkadia` `scripts/platform_integration_proof.py` proves
the *platform* leg of the integration. Observing a **deployed** Media OS for G6
requires this probe: fetch `source_revision` from the product host and compare it
to the revision the proof was driven from. Until that comparison is wired, the
deployed leg is `PARTIAL`, not closed.
