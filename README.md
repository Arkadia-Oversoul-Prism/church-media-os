# Church Media OS

An operations system for church media departments: services, production tasks, equipment
stewardship, volunteers, media assets, the institutional archive and the reports that connect
them. Built as a standalone product with its own database and identity provider — no runtime
dependency on any other application.

Initial design partner: **Calvary Baptist Church, Samaru, Zaria, Nigeria** (Media department,
NGN, Africa/Lagos). Institution details are configuration, not business logic.

## Stack

- Next.js 15 (App Router) + React 19 + TypeScript
- Tailwind CSS with a midnight/ivory/gold design system
- Prisma 6 with PostgreSQL (dedicated Neon project)
- Zod validation on every write, server-side authorization on every query and mutation
- Firebase Authentication (client SDK) with server-side Firebase ID-token verification using Google's public signing certificates
- Identity is the Arkadia Sovereign ID Firebase project (`arkadia-2d4a7`); institutional authorization stays in this application's database
- Vercel deployment

## Routes

| Route | Purpose |
| --- | --- |
| `/sign-in` | Firebase sign-in, or role-based demonstration sign-in when enabled |
| `/setup` | One-time institution bootstrap (requires `INSTITUTION_SETUP_SECRET`) |
| `/access-pending` | Signed in without an active membership |
| `/overview` | Dashboard: services, tasks, equipment, volunteers, media, incidents, activity |
| `/services`, `/services/new`, `/services/[id]`, `/services/[id]/edit` | Services and their connected records |
| `/production`, `/production/new`, `/production/[id]` | Production tasks, assignment and history |
| `/equipment`, `/equipment/new`, `/equipment/[id]` | Equipment, custody, maintenance, incidents |
| `/volunteers`, `/volunteers/new`, `/volunteers/[id]` | Profiles, skills, training, assignments |
| `/media`, `/media/new`, `/media/[id]` | Media library, versions, lifecycle transitions |
| `/archive`, `/archive/new`, `/archive/[id]` | Institutional archive records |
| `/reports` | Operational reports computed from persisted records |
| `/settings` | Institution, departments, membership, preferences |
| `/api/health` | Liveness probe |
| `/api/auth/session`, `/api/auth/demo`, `/api/auth/sign-out` | Session endpoints |
| `/api/files/[versionId]`, `/api/archive/[id]/file` | Authorized file streaming |

## Local setup

```bash
npm install
cp .env.example .env          # fill DATABASE_URL, AUTH_SECRET, storage and auth settings
npm run db:check              # verifies the database is identifiable as Church Media OS
npm run db:migrate            # prisma migrate deploy, behind the database guard
npm run db:seed               # idempotent demonstration data
npm run dev
```

Open <http://localhost:3000>. With `AUTH_DEMO_MODE=true` and the seed applied, `/sign-in`
offers five demonstration identities:

| Role | Email |
| --- | --- |
| Owner | owner@klcc-demo.churchmediaos.app |
| Administrator | admin@klcc-demo.churchmediaos.app |
| Department Lead | lead@klcc-demo.churchmediaos.app |
| Volunteer | volunteer@klcc-demo.churchmediaos.app |
| Viewer | viewer@klcc-demo.churchmediaos.app |

Demonstration sign-in is disabled unless `AUTH_DEMO_MODE=true`, and it only resolves identities
whose `firebaseUid` starts with `demo:` inside an institution marked `isDemo`. It never creates
a public administrator.

## Environment variables

See `.env.example` for the full list. Required in production:

- `DATABASE_URL` — dedicated Neon PostgreSQL connection string whose database name includes
  `church_media_os` (or set `EXPECTED_DB_NAME`). `CHURCH_MEDIA_OS_DATABASE_URL` may be used to
  pin the connection explicitly; it takes precedence over `DATABASE_URL`.
- `AUTH_SECRET` — signs the session cookie.
- `FIREBASE_PROJECT_ID` — must match the Firebase project used by the client configuration
  (`arkadia-2d4a7` for the Arkadia Sovereign ID integration). No Firebase Admin service-account
  key is required.
- Firebase client: `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`,
  `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` — the same project;
  `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=arkadia-2d4a7.firebaseapp.com`.
- `APP_URL` — public deployment URL.
- `STORAGE_DRIVER=s3` plus `S3_*` values for durable uploads.
- `INSTITUTION_SETUP_SECRET` — 16+ characters, only needed for the one-time bootstrap.

`AUTH_DEMO_MODE` must remain `false` on public deployments.

## Database safety

Every script that can write to a database runs through `src/lib/db/safety.ts`:

- refuses a missing or non-PostgreSQL URL;
- refuses database names matching known unrelated projects (Arkadia, `personal_writer`);
- refuses the configured `ARKADIA_DATABASE_URL` and hosts in `FORBIDDEN_DATABASE_HOSTS`;
- requires the database name to include `church_media_os` unless `EXPECTED_DB_NAME` is set.

The application itself resolves the same guard at startup, so a platform-injected `DATABASE_URL`
for another project cannot silently become the Church Media OS database. No script performs a
destructive reset; migrations are applied with `prisma migrate deploy`.

## Migrations and seed

```bash
npm run db:migrate     # guarded `prisma migrate deploy`
npm run db:seed        # idempotent demonstration data
```

The seed is safe to re-run: every record is upserted by a deterministic identifier and demo files
are written to deterministic storage keys. It creates a demonstration institution
(`kingdom-life-christian-centre-demo`, `isDemo = true`) with services, tasks, equipment and custody,
maintenance, incidents, volunteers, training, media with preserved versions, archive records and
activity history.

To reset a local database only, drop and recreate it manually and re-run `npm run db:migrate`
and `npm run db:seed`. Never reset a remote database.

## Identity provider (Arkadia Sovereign ID)

Church Media OS signs users in with the same Firebase project as Arkadia Sovereign ID, so an
existing Arkadia account is used directly: no second account, no password change, no OIDC/SAML
broker.

| Setting | Value |
| --- | --- |
| Firebase project | `arkadia-2d4a7` |
| Auth domain | `arkadia-2d4a7.firebaseapp.com` |
| Sign-in method | Email/password — the provider the Arkadia console uses |
| Server verifier | RS256 against Google's public certificates; `aud` and `iss` pinned to `arkadia-2d4a7` |

Evidence, read-only on 2026-12-17:

- The canonical Render origin `https://arkadia-qzu4.onrender.com` serves a runtime-injected
  `/firebase-config.js` whose `projectId` is `arkadia-2d4a7` and `authDomain` is
  `arkadia-2d4a7.firebaseapp.com`. Its `/api/version` reports
  `canonical_deployment: one_reconciled_deployment` and `revision_conflict: false`.
- Arkadia's `entrypoint.sh` writes that file from `VITE_FIREBASE_*` at container start;
  `web/arkadia_console/src/lib/firebase.ts` consumes it.
- `tests/production/firebase_harness.py` pins `DEFAULT_FIREBASE_PROJECT_ID = "arkadia-2d4a7"`.
- `docs/control-plane/evidence/arkadia-one-console-walkthrough-01/EVIDENCE.md` records the same
  project for the live console and shows the provider rejecting an invalid credential.

Shared identity is not shared authorization. Church Media OS resolves the user by verified
Firebase UID, then reads institution, department and role only from its own PostgreSQL
membership records. A valid Arkadia token without a membership lands on `/access-pending`.

The browser project (`NEXT_PUBLIC_FIREBASE_PROJECT_ID`) and the server project
(`FIREBASE_PROJECT_ID`) must identify the same project. `firebaseIdentityConfig()` rejects a
mismatch, an incomplete client configuration, or an `authDomain` that belongs to another
project, and the session endpoint answers 503 instead of verifying a token against a different
audience. No Firebase Admin service-account key is used.

## Authentication and authorization

- Firebase ID tokens are verified server-side against Google's published RS256 signing certificates, with project audience, issuer, subject and time claims checked. No service-account private key is used.
- After successful verification, the server issues an eight-hour HMAC-signed, httpOnly, same-site session cookie using `AUTH_SECRET`; invalid signatures and expired sessions fail closed.
- User identity comes only from the verified token. `institutionId`, `uid`, role and ownership
  values submitted by the client are ignored.
- Institution context is resolved from the authenticated user's active membership.
- Roles: `OWNER`, `ADMIN`, `DEPARTMENT_LEAD`, `VOLUNTEER`, `VIEWER`, enforced in
  `src/lib/auth/policy.ts` and asserted in every domain function.
- Department leads are confined to their own department. Volunteers can update progress only on
  tasks assigned to their membership.
- Institutions are created once through `/setup` with the server-side setup secret; there is no
  public registration that grants a role.

## Testing

```bash
# one-time: create a separate test database and migrate it
createdb church_media_os_test
DATABASE_URL="postgresql://…/church_media_os_test?schema=public" npx prisma migrate deploy

npm test          # vitest: unit + integration against the real test database
npm run typecheck
npm run lint
npm run build
npm run smoke     # health check + unauthenticated redirect against a running server
```

The suite refuses to run against a database whose name does not end in `_test`. It covers
database guards, role enforcement, department scoping, cross-institution isolation, custody
rules, media versions and lifecycle, task assignment, archive uniqueness and dashboard metrics.

## Deployment (Vercel)

1. Create a dedicated Neon project/database named with `church_media_os`.
2. Import this repository into Vercel and set the environment variables above. Use the Arkadia
   Sovereign ID values: `FIREBASE_PROJECT_ID=arkadia-2d4a7`,
   `NEXT_PUBLIC_FIREBASE_PROJECT_ID=arkadia-2d4a7`,
   `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=arkadia-2d4a7.firebaseapp.com`, plus the web API key and
   app ID from the Firebase console.
3. In Firebase Console → Authentication → Settings → Authorized domains, add the Vercel
   production domain and each preview domain you intend to use. This is a console action that
   cannot be performed from the repository, and sign-in fails on an unauthorized domain. Confirm
   the Email/Password provider is enabled (it already is for Arkadia).
4. Run `npm run db:migrate` against the Neon database from a trusted machine or CI step.
5. Deploy. `vercel.json` uses `npm run build` (which runs `prisma generate`).
6. Sign in with an existing Arkadia account, then visit `/setup` with the setup secret to create
   the institution once and become its owner.
7. Run `npm run db:seed` only if you want demonstration data in that environment.

Storage note: Vercel's filesystem is ephemeral. Use `STORAGE_DRIVER=s3` (AWS S3, Cloudflare R2,
Backblaze B2 or MinIO). The `local` driver is labelled as demo storage in the UI and must not be
presented as durable.

## Known limitations

- Real Arkadia-account sign-in has not been exercised end-to-end from this repository. It requires
  a deployed domain authorized in the Firebase project plus a real account; the verification is
  user-operated after deployment.
- Demonstration sign-in is a local/demo convenience, not a production identity provider.
- Files are limited to 25 MB and a fixed allow-list of MIME types.
- Reports cover fixed windows (30/90/365 days) and operational summaries only; there is no
  financial or attendance reporting.
- No email delivery: memberships are matched by email at first Firebase sign-in, but invitations
  are not sent automatically.
- Volunteer progression is a record of training and skills, not automated certification.
- Local storage mode is not durable on Vercel; production must configure S3.
