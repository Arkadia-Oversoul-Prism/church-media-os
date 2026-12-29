# Arkadia One integration — read-only adapter (Media OS)

Status: **IMPLEMENTED — TESTS PASSED — ACCEPTANCE NOT CLAIMED**

This document describes the first production-grade integration surface between
Church Media OS and Arkadia One. It is deliberately the smallest slice that is
true: it proves identity, workspace and installation discovery, and it writes
nothing.

Governing contracts, in `Arkadia-Oversoul-Prism/Arkadia`:

- `docs/architecture/ARKADIA-PRODUCT-INTEGRATION-CONTRACTS-02.md` (§4, §5.1,
  §5.2, §5.4, §6, §8, §9)
- `docs/architecture/ARKADIA-ORGANISATIONAL-WORKSPACE-CONTRACT-01.md`

## 1. What is proven, and what is not

| Property | State | Where the evidence is |
| --- | --- | --- |
| Identity mapping (Firebase subject → platform subject ref) | Proven | `tests/unit/arkadia-platform-client.test.ts`, live run |
| Workspace mapping (caller's eligible workspaces) | Proven, read-only | same |
| Installation discovery (is this product installed and enabled) | Proven | same |
| Permission enforcement on the product side | Proven | `tests/integration/arkadia-discovery-route.test.ts` |
| Permission enforcement on the platform side | Proven (platform-observed) | live run: foreign subject → `404`, no token → `401` |
| Revocation behaviour | Proven | live run: revoke → `NOT_INSTALLED`, `integrated=false` |
| Suspension behaviour | Proven | live run: suspend → workspace leaves discovery |
| Failure isolation (outage never reads as "not installed") | Proven | unit suite + negative control |
| Contract version negotiation | Proven | unit suite |
| Project and production discovery | **Not implemented** | needs the tenant mapping, §5.5 |
| Task, assignment, approval, deliverable visibility | **Not implemented** | needs the tenant mapping and a shared-capability decision (§11 Slice 3) |
| Audit provenance on the platform side | Provided by the platform | platform `workspace_audit_events`; this adapter writes none |
| Governed write operations | **Not implemented, by design** | requires read-only acceptance first |
| Tenant mapping (institution ↔ workspace) | **Not implemented, by design** | §5.5 calls it a controlled write requiring separate approval and audit |
| Machine / service identity for background jobs | **Not implemented** | §4.2 deliberately selects no service credential |

A connected application is not a cross-product permission. Discovery grants no
access to any Media OS domain record, and no Arkadia domain record.

## 2. Surfaces

Both routes are server-side only and set `Cache-Control: no-store`.

### `GET /api/integration/arkadia/discovery`

Requires `Authorization: Bearer <Firebase ID token>`.

The browser presents its current ID token. The product keeps no long-lived copy
of it: the existing sign-in flow verifies the token once and stores only an
HMAC-signed session cookie holding `uid` and `email`, so there is nothing to
forward from a stored session. This is the reason the adapter takes the token on
the request rather than reading it from the cookie.

Order of enforcement, all server-side:

1. Token present → otherwise `401 TOKEN_REQUIRED`.
2. Token verifies (signature, issuer, audience, expiry) → otherwise `401 TOKEN_INVALID`.
3. Caller holds an **ACTIVE** membership in this product → otherwise
   `403 PRODUCT_MEMBERSHIP_REQUIRED`. This check runs **before any platform call**,
   so a caller with a valid Arkadia token but no Media OS membership cannot even
   learn which workspaces exist.
4. Platform identity, workspace list and per-workspace installation state.

Response, `200`:

```json
{
  "integration": {
    "contract_version": "1",
    "identity": { "subject_ref": "...", "provider": "firebase", "email": "...", "email_verified": true },
    "product": { "product_id": "church-media-os", "membership_id": "...", "role": "OWNER",
                 "institution_id": "...", "institution_name": "..." },
    "workspaces": [
      { "workspace_id": "...", "workspace_type": "ORGANISATION", "display_name": "...",
        "lifecycle": "ACTIVE", "caller_role": "MEMBER", "caller_status": "ACTIVE",
        "installation": { "installation_id": "...", "state": "ENABLED" }, "integrated": true }
    ],
    "truncated": false,
    "request_id": "cmo-..."
  }
}
```

`integrated` is true only when **all three** predicates hold: the workspace is
`ACTIVE`, the caller's membership is `ACTIVE`, and this product's installation is
`ENABLED` (§9). A partial predicate never widens access.

Personal workspaces are listed with `installation: null` and `integrated: false`:
a product cannot be installed to a personal workspace.

### `GET /api/integration/arkadia/health`

Operator inspection only (§8.10). Reports the consumed contract version and
whether a platform origin is configured. It performs **no outbound request**, so
reading it is never a reachability proof. It returns no credential and no caller
identity.

## 3. Configuration

| Variable | Meaning |
| --- | --- |
| `ARKADIA_PLATFORM_BASE_URL` | Origin of the Arkadia deployment, e.g. `https://arkadia-qzu4.onrender.com`. Empty disables the adapter: discovery answers `503 PLATFORM_NOT_CONFIGURED`. |
| `FIREBASE_PROJECT_ID` | Must equal the Arkadia deployment's Firebase project; token audience is checked against it. |

No new credential is introduced. The adapter reuses the product's existing
Firebase identity configuration and forwards the caller's own token.

## 4. Failure mapping

The adapter never converts a failure into an empty success (§8.7). Every platform
interaction yields either shape-validated data or one of:

| Platform observation | Adapter code | Route status |
| --- | --- | --- |
| no origin configured | `PLATFORM_NOT_CONFIGURED` | 503 |
| `401` | `PLATFORM_UNAUTHORIZED` | 401 |
| `403` | `PLATFORM_FORBIDDEN` | 403 |
| `404` on the installation read | *not a failure* — reported as `installation: null` | 200 |
| `404` elsewhere | `PLATFORM_NOT_FOUND` | 404 |
| `409` | `PLATFORM_CONFLICT` | 409 |
| `422` | `PLATFORM_INVALID` | 422 |
| `429` | `PLATFORM_RATE_LIMITED` | 429 |
| `5xx` / `503` | `PLATFORM_UNAVAILABLE` | 503 |
| contract version ≠ `1` | `PLATFORM_INCOMPATIBLE_VERSION` | 502 |
| unparseable or unbounded body | `PLATFORM_MALFORMED_RESPONSE` | 502 |
| timeout (4 s) | `PLATFORM_TIMEOUT` | 504 |
| transport failure, TLS error, redirect | `PLATFORM_UNREACHABLE` | 503 |

The `404 → installation: null` row is the one place a failure-shaped status is a
legitimate answer, and it is written as one deliberate branch. Every other
failure fails the whole discovery. A negative control in the unit suite
reintroduces the "collapse every error to `null`" defect and asserts the outage
test reddens.

Redirects are not followed: following one would move the caller's bearer token to
another origin.

## 5. Security properties

- The token is used for one outbound request and never persisted, logged or
  echoed into a result object; the unit suite asserts the token never appears in a
  result, on success and on failure.
- Tokens are not written to product records or logs (§4.3).
- No browser-supplied value is treated as authority: the workspace list and
  installation state come from the platform, resolved against the verified
  subject; the product membership comes from the product database.
- The adapter cannot mint, rotate or store any platform credential.
- Cross-tenant reads return `404`, deliberately indistinguishable from an absent
  resource.
- The product holds no copy of the platform's data and the platform holds no copy
  of the product's. There is no shared database and no shared credential.

## 6. Operator verification

Read-only, against any deployment (never prints the token):

```bash
ARKADIA_PLATFORM_BASE_URL=https://<origin> \
FIREBASE_PROJECT_ID=<project> \
ARKADIA_ID_TOKEN='<a real Firebase ID token for the caller>' \
npx tsx scripts/arkadia-integration-proof.ts
```

Exit codes: `0` observed, `1` platform failure, `2` missing configuration.

`ARKADIA_PROOF_ACCEPT_UNVERIFIED=1` skips signature verification and prints a
warning. It exists for a development platform whose token verification is
disabled. Never set it against production.

## 7. Recovery

| Symptom | Meaning | Action |
| --- | --- | --- |
| `503 PLATFORM_NOT_CONFIGURED` | `ARKADIA_PLATFORM_BASE_URL` unset or blank | Set it and redeploy the product; no platform change needed. |
| `502 PLATFORM_INCOMPATIBLE_VERSION` | Platform advertises a contract version this adapter was not written against | Do not "fix" by relaxing the check. Deploy a matching adapter or a matching platform. |
| `504` / `503 PLATFORM_UNREACHABLE` | Platform down or unreachable from the product's egress | Media OS keeps working: no Media OS feature depends on discovery. |
| `401 TOKEN_INVALID` for a signed-in user | Product and platform use different Firebase projects | Check `FIREBASE_PROJECT_ID` on both sides. |
| `403 PRODUCT_MEMBERSHIP_REQUIRED` | Caller has no ACTIVE Media OS membership | Fix the membership; this is not a platform problem. |
| `403 PLATFORM_FORBIDDEN` | Caller is not an active member of that workspace | Expected; the workspace is not their authority. |
| `integrated=false` with `installation=null` | Product revoked or never installed | Re-install through the platform's administrator flow; revocation is immediate and audited. |

Rollback is a configuration change: blank `ARKADIA_PLATFORM_BASE_URL` and the
adapter answers `503` for discovery while every existing Media OS feature
continues to work unchanged. No database migration is involved in either
direction.

## 8. Known limitations, stated rather than implied

1. **No UI surface yet.** The route exists and is tested; a workspace picker that
   consumes it is the next bounded slice. Nothing in the current UI claims an
   Arkadia connection.
2. **No tenant mapping.** Consequently no Media OS domain record is scoped to an
   Arkadia workspace, and nothing is shared. This is the gate before any of the
   remaining discovery proofs in the programme directive.
3. **The platform catalogue still reports `adapter_state: "NOT_IMPLEMENTED"`**
   for both products. That field is the platform's view and is not updated by this
   change; it needs a platform-side decision about how adapter state is registered.
4. **The read-only slice is not accepted.** Merged is not accepted, and accepted is
   not commissioned.
