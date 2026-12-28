import type { Metadata } from "next";
import Link from "next/link";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { getSettings, listUserInstitutions, roleLabel } from "@/lib/domain/settings";
import {
  createDepartmentAction,
  inviteMemberAction,
  switchInstitutionAction,
  updateDepartmentAction,
  updateInstitutionAction,
  updateMembershipAction,
  updatePreferencesAction,
  updateProfileAction,
} from "@/app/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { ArkadiaIntegrationPanel } from "@/components/integration/arkadia-integration-panel";
import { StatusPill } from "@/components/domain/status-pill";
import { firebaseIdentityConfig } from "@/lib/env";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CheckboxField, Field, Input, Select, Textarea } from "@/components/ui/field";
import { KeyValue } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Settings" };

const TABS = [
  { key: "profile", label: "Profile" },
  { key: "institution", label: "Institution" },
  { key: "teams", label: "Teams" },
  { key: "members", label: "Membership & roles" },
  { key: "operations", label: "Operations" },
  { key: "arkadia", label: "Arkadia" },
  { key: "access", label: "Access & security" },
] as const;

const TAB_ALIASES: Record<string, (typeof TABS)[number]["key"]> = {
  departments: "teams",
  preferences: "operations",
};

function plural(count: number, singular: string) {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

const ROLE_KEYS = ["OWNER", "ADMIN", "DEPARTMENT_LEAD", "VOLUNTEER", "VIEWER"] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requirePageContext();
  const params = await searchParams;
  const requested = params.tab ? TAB_ALIASES[params.tab] ?? params.tab : "profile";
  const tab = (TABS.some((entry) => entry.key === requested) ? requested : "profile") as
    | "profile"
    | "institution"
    | "teams"
    | "members"
    | "operations"
    | "arkadia"
    | "access";

  const [settings, memberships] = await Promise.all([getSettings(ctx), listUserInstitutions(ctx)]);
  const canUpdateInstitution = can(ctx.membership.role, "institution.update");
  const canManageDepartments = can(ctx.membership.role, "department.manage");
  const canManageMembers = can(ctx.membership.role, "membership.manage");
  const isDemoIdentity = ctx.user.firebaseUid.startsWith("demo:");
  const identityConfig = firebaseIdentityConfig();

  return (
    <>
      <PageHeader
        eyebrow="Governance"
        title="Settings"
        description="Institution profile, departments, membership and operational preferences. Governance is configurable; nothing assumes a denominational structure."
      />

      <div className="mb-5 flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1">
        {TABS.map((entry) => (
          <Link
            key={entry.key}
            href={`/settings?tab=${entry.key}`}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === entry.key ? "bg-forest text-ivory-50" : "text-ink-muted hover:bg-ivory-100"
            }`}
          >
            {entry.label}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {tab === "profile" ? (
            <Card>
              <CardHeader
                title="Personal identity"
                description="Your verified identity. Institutional role and department come from your membership, not from this profile."
              />
              <CardBody className="space-y-5">
                <div className="flex items-center gap-4">
                  <Avatar name={ctx.user.displayName} size="lg" />
                  <div>
                    <p className="font-display text-xl text-forest">{ctx.user.displayName}</p>
                    <p className="text-sm text-ink-muted">{ctx.user.email}</p>
                  </div>
                </div>
                <ActionForm action={updateProfileAction} submitLabel="Save display name" size="sm" variant="secondary">
                  <Field label="Display name" htmlFor="displayName" required>
                    <Input id="displayName" name="displayName" defaultValue={ctx.user.displayName} required />
                  </Field>
                </ActionForm>
                <dl className="divide-y divide-line/70 border-t border-line/70 pt-2">
                  <KeyValue label="Sign-in identity">
                    {isDemoIdentity ? "Demonstration session" : "Arkadia Sovereign ID"} ·{" "}
                    {isDemoIdentity ? "no external identity provider" : "verified Firebase subject"}{" "}
                    <span className="font-mono text-xs text-ink-soft">{ctx.user.firebaseUid.slice(0, 12)}…</span>
                  </KeyValue>
                  <KeyValue label="Institutional role">{roleLabel(ctx.membership.role)}</KeyValue>
                  <KeyValue label="Institution">{ctx.institution.name}</KeyValue>
                  <KeyValue label="Department">{ctx.institution.departmentName}</KeyValue>
                </dl>
              </CardBody>
            </Card>
          ) : null}

          {tab === "access" ? (
            <>
              <Card>
                <CardHeader
                  title="Session and identity"
                  description="Authentication establishes who you are. Authorization is resolved separately from your membership."
                />
                <CardBody>
                  <dl className="divide-y divide-line/70">
                    <KeyValue label="Identity provider">
                      {isDemoIdentity ? "Demonstration mode (no external provider)" : "Arkadia Sovereign ID (shared Firebase project)"}
                    </KeyValue>
                    <KeyValue label="Session">Signed, httpOnly cookie · eight-hour expiry</KeyValue>
                    <KeyValue label="Institution scope">{ctx.institution.name}</KeyValue>
                    <KeyValue label="Role">{roleLabel(ctx.membership.role)}</KeyValue>
                  </dl>
                  <form action="/api/auth/sign-out" method="post" className="mt-4">
                    <button
                      type="submit"
                      className="inline-flex items-center rounded-md border border-line bg-white px-3 py-2 text-sm font-medium text-forest hover:border-critical/60 hover:text-critical"
                    >
                      Sign out of this session
                    </button>
                  </form>
                </CardBody>
              </Card>

              <Card>
                <CardHeader title="What your role permits" description="Enforced on the server for every protected query and mutation." />
                <CardBody>
                  <ul className="divide-y divide-line/70 text-sm">
                    {[
                      { label: "Create and update services", allowed: can(ctx.membership.role, "service.create") },
                      { label: "Create and assign production tasks", allowed: can(ctx.membership.role, "task.create") },
                      { label: "Check equipment in and out", allowed: can(ctx.membership.role, "equipment.checkout") },
                      { label: "Resolve equipment incidents", allowed: can(ctx.membership.role, "incident.resolve") },
                      { label: "Manage volunteers and assignments", allowed: can(ctx.membership.role, "assignment.manage") },
                      { label: "Approve media", allowed: can(ctx.membership.role, "media.approve") },
                      { label: "Publish approved media", allowed: can(ctx.membership.role, "media.publish") },
                      { label: "File institutional archive records", allowed: can(ctx.membership.role, "archive.create") },
                      { label: "Manage membership and roles", allowed: can(ctx.membership.role, "membership.manage") },
                    ].map((entry) => (
                      <li key={entry.label} className="flex items-center justify-between gap-3 py-2">
                        <span className="text-ink-muted">{entry.label}</span>
                        <span className={`text-xs font-medium ${entry.allowed ? "text-positive" : "text-ink-soft"}`}>
                          {entry.allowed ? "Permitted" : "Not permitted"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            </>
          ) : null}

          {tab === "institution" ? (
            <Card>
              <CardHeader
                title="Institution profile"
                description="These values drive dates, currency and the default department across the application."
              />
              <CardBody>
                {canUpdateInstitution ? (
                  <ActionForm action={updateInstitutionAction} submitLabel="Save institution" pendingLabel="Saving…">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <Field label="Institution name" htmlFor="name" required className="md:col-span-2">
                        <Input id="name" name="name" defaultValue={settings.institution.name} required />
                      </Field>
                      <Field label="Location" htmlFor="location" required>
                        <Input id="location" name="location" defaultValue={settings.institution.location} required />
                      </Field>
                      <Field label="Country" htmlFor="country" required>
                        <Input id="country" name="country" defaultValue={settings.institution.country} required />
                      </Field>
                      <Field label="Primary department" htmlFor="departmentName" required>
                        <Input id="departmentName" name="departmentName" defaultValue={settings.institution.departmentName} required />
                      </Field>
                      <Field label="Currency" htmlFor="currency" required>
                        <Input id="currency" name="currency" defaultValue={settings.institution.currency} required />
                      </Field>
                      <Field label="Timezone" htmlFor="timezone" required className="md:col-span-2">
                        <Input id="timezone" name="timezone" defaultValue={settings.institution.timezone} required />
                      </Field>
                    </div>
                  </ActionForm>
                ) : (
                  <dl className="divide-y divide-line/70">
                    <KeyValue label="Institution name">{settings.institution.name}</KeyValue>
                    <KeyValue label="Location">{settings.institution.location}</KeyValue>
                    <KeyValue label="Country">{settings.institution.country}</KeyValue>
                    <KeyValue label="Primary department">{settings.institution.departmentName}</KeyValue>
                    <KeyValue label="Currency">{settings.institution.currency}</KeyValue>
                    <KeyValue label="Timezone">{settings.institution.timezone}</KeyValue>
                    <KeyValue label="Slug">
                      <span className="font-mono text-xs">{settings.institution.slug}</span>
                    </KeyValue>
                  </dl>
                )}
              </CardBody>
            </Card>
          ) : null}

          {tab === "teams" ? (
            <>
              <Card>
                <CardHeader title="Departments" description="Departments scope leads and operational assignments." />
                <ul className="divide-y divide-line/70">
                  {settings.departments.length === 0 ? (
                    <li className="px-5 py-6 text-sm text-ink-muted">No departments yet.</li>
                  ) : (
                    settings.departments.map((department) => (
                      <li key={department.id} className="px-5 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-ink">
                              {department.name}
                              {!department.isActive ? <span className="ml-2 text-xs text-ink-soft">(inactive)</span> : null}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {department.description ?? "No description"} · {plural(department._count.memberships, "member")} ·{" "}
                              {plural(department._count.volunteers, "volunteer")} · {plural(department._count.services, "service")}
                            </p>
                          </div>
                          {canManageDepartments ? (
                            <details>
                              <summary className="cursor-pointer text-xs text-ink-muted underline decoration-brass underline-offset-4">
                                Edit
                              </summary>
                              <div className="mt-3 w-full min-w-[280px] rounded-lg border border-line bg-ivory-50 p-3">
                                <ActionForm action={updateDepartmentAction} submitLabel="Save department" size="sm" compact>
                                  <input type="hidden" name="departmentId" value={department.id} />
                                  <Field label="Name" htmlFor={`dept-name-${department.id}`} required>
                                    <Input id={`dept-name-${department.id}`} name="name" defaultValue={department.name} required />
                                  </Field>
                                  <Field label="Description" htmlFor={`dept-desc-${department.id}`}>
                                    <Textarea id={`dept-desc-${department.id}`} name="description" defaultValue={department.description ?? ""} />
                                  </Field>
                                  <CheckboxField name="isActive" label="Active department" defaultChecked={department.isActive} />
                                </ActionForm>
                              </div>
                            </details>
                          ) : null}
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </Card>

              {canManageDepartments ? (
                <Card>
                  <CardHeader title="Create department" description="For example Media, Sound, Livestream or Photography." />
                  <CardBody>
                    <ActionForm action={createDepartmentAction} submitLabel="Create department" size="sm" resetOnSuccess>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <Field label="Name" htmlFor="new-department" required>
                          <Input id="new-department" name="name" required />
                        </Field>
                        <Field label="Description" htmlFor="new-department-description">
                          <Input id="new-department-description" name="description" />
                        </Field>
                      </div>
                    </ActionForm>
                  </CardBody>
                </Card>
              ) : null}
            </>
          ) : null}

          {tab === "members" ? (
            <>
              <Card>
                <CardHeader
                  title="Membership"
                  description="Roles are enforced on the server for every protected query and mutation."
                />
                {settings.memberships ? (
                  <ul className="divide-y divide-line/70">
                    {settings.memberships.map((membership) => (
                      <li key={membership.id} className="px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <Avatar name={membership.user.displayName} size="sm" />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-ink">
                                {membership.user.displayName}
                                {membership.userId === ctx.user.id ? <span className="ml-2 text-xs text-ink-soft">(you)</span> : null}
                              </p>
                              <p className="truncate text-xs text-ink-muted">{membership.user.email}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill value={membership.role.key} />
                            <StatusPill value={membership.status} />
                            {membership.department ? <Badge tone="neutral">{membership.department.name}</Badge> : null}
                          </div>
                        </div>
                        {canManageMembers ? (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs text-ink-muted underline decoration-brass underline-offset-4">
                              Change role or status
                            </summary>
                            <div className="mt-3 rounded-lg border border-line bg-ivory-50 p-3">
                              <ActionForm action={updateMembershipAction} submitLabel="Update membership" size="sm" compact>
                                <input type="hidden" name="membershipId" value={membership.id} />
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                  <Field label="Role" htmlFor={`role-${membership.id}`} required>
                                    <Select id={`role-${membership.id}`} name="roleKey" defaultValue={membership.role.key}>
                                      {ROLE_KEYS.map((key) => (
                                        <option key={key} value={key}>
                                          {roleLabel(key)}
                                        </option>
                                      ))}
                                    </Select>
                                  </Field>
                                  <Field label="Status" htmlFor={`status-${membership.id}`} required>
                                    <Select id={`status-${membership.id}`} name="status" defaultValue={membership.status}>
                                      <option value="ACTIVE">Active</option>
                                      <option value="INVITED">Invited</option>
                                      <option value="SUSPENDED">Suspended</option>
                                    </Select>
                                  </Field>
                                  <Field label="Department" htmlFor={`dept-${membership.id}`}>
                                    <Select id={`dept-${membership.id}`} name="departmentId" defaultValue={membership.departmentId ?? ""}>
                                      <option value="">No department</option>
                                      {settings.departments.map((department) => (
                                        <option key={department.id} value={department.id}>
                                          {department.name}
                                        </option>
                                      ))}
                                    </Select>
                                  </Field>
                                  <Field label="Title" htmlFor={`title-${membership.id}`}>
                                    <Input id={`title-${membership.id}`} name="title" defaultValue={membership.title ?? ""} />
                                  </Field>
                                </div>
                              </ActionForm>
                            </div>
                          </details>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <CardBody>
                    <p className="text-sm text-ink-muted">
                      Membership administration is limited to institution owners and administrators.
                    </p>
                  </CardBody>
                )}
              </Card>

              {canManageMembers ? (
                <Card>
                  <CardHeader
                    title="Add a member"
                    description="The person must sign in with this email. Their Firebase identity is matched to the membership."
                  />
                  <CardBody>
                    <ActionForm action={inviteMemberAction} submitLabel="Create membership" size="sm" resetOnSuccess>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <Field label="Email" htmlFor="invite-email" required>
                          <Input id="invite-email" name="email" type="email" required />
                        </Field>
                        <Field label="Display name" htmlFor="invite-name">
                          <Input id="invite-name" name="displayName" />
                        </Field>
                        <Field label="Role" htmlFor="invite-role" required>
                          <Select id="invite-role" name="roleKey" defaultValue="VOLUNTEER">
                            {ROLE_KEYS.map((key) => (
                              <option key={key} value={key}>
                                {roleLabel(key)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Department" htmlFor="invite-department">
                          <Select id="invite-department" name="departmentId" defaultValue="">
                            <option value="">No department</option>
                            {settings.departments.map((department) => (
                              <option key={department.id} value={department.id}>
                                {department.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Title" htmlFor="invite-title" className="md:col-span-2">
                          <Input id="invite-title" name="title" placeholder="Livestream lead" />
                        </Field>
                      </div>
                    </ActionForm>
                  </CardBody>
                </Card>
              ) : null}
            </>
          ) : null}

          {tab === "operations" ? (
            <Card>
              <CardHeader title="Operational preferences" description="Defaults applied when creating services and tasks." />
              <CardBody>
                {canUpdateInstitution ? (
                  <ActionForm action={updatePreferencesAction} submitLabel="Save preferences" size="sm">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <Field label="Default venue" htmlFor="defaultVenue" required>
                        <Input id="defaultVenue" name="defaultVenue" defaultValue={settings.preferences.defaultVenue} required />
                      </Field>
                      <Field label="Default service duration (minutes)" htmlFor="defaultDuration" required>
                        <Input
                          id="defaultDuration"
                          name="defaultServiceDurationMinutes"
                          type="number"
                          min={15}
                          max={720}
                          step={15}
                          defaultValue={settings.preferences.defaultServiceDurationMinutes}
                          required
                        />
                      </Field>
                      <Field label="Default call time before service (minutes)" htmlFor="defaultCall" required>
                        <Input
                          id="defaultCall"
                          name="defaultCallTimeMinutes"
                          type="number"
                          min={0}
                          max={360}
                          defaultValue={settings.preferences.defaultCallTimeMinutes}
                          required
                        />
                      </Field>
                      <div className="flex items-end">
                        <CheckboxField
                          name="requireMediaApproval"
                          label="Require media approval before publishing"
                          defaultChecked={settings.preferences.requireMediaApproval}
                        />
                      </div>
                    </div>
                  </ActionForm>
                ) : (
                  <dl className="divide-y divide-line/70">
                    <KeyValue label="Default venue">{settings.preferences.defaultVenue}</KeyValue>
                    <KeyValue label="Default duration">{settings.preferences.defaultServiceDurationMinutes} minutes</KeyValue>
                    <KeyValue label="Default call time">{settings.preferences.defaultCallTimeMinutes} minutes before</KeyValue>
                    <KeyValue label="Media approval">
                      {settings.preferences.requireMediaApproval ? "Required" : "Not enforced"}
                    </KeyValue>
                  </dl>
                )}
              </CardBody>
            </Card>
          ) : null}

          {tab === "arkadia" ? (
            <ArkadiaIntegrationPanel
              firebaseConfig={identityConfig.ok ? identityConfig.client : null}
              sessionKind={isDemoIdentity ? "demo" : "firebase"}
            />
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Your membership" />
            <CardBody className="space-y-3">
              <div className="flex items-center gap-3">
                <Avatar name={ctx.user.displayName} />
                <div>
                  <p className="text-sm font-medium text-ink">{ctx.user.displayName}</p>
                  <p className="text-xs text-ink-muted">{ctx.user.email}</p>
                </div>
              </div>
              <dl className="divide-y divide-line/70">
                <KeyValue label="Role">{roleLabel(ctx.membership.role)}</KeyValue>
                <KeyValue label="Department">{ctx.institution.departmentName}</KeyValue>
                <KeyValue label="Institution">{ctx.institution.name}</KeyValue>
              </dl>
            </CardBody>
          </Card>

          {memberships.length > 1 ? (
            <Card>
              <CardHeader title="Switch institution" description="You have active memberships in more than one institution." />
              <CardBody>
                <ActionForm action={switchInstitutionAction} submitLabel="Switch" size="sm">
                  <Field label="Institution" htmlFor="switch-institution">
                    <Select id="switch-institution" name="institutionId" defaultValue={ctx.institution.id}>
                      {memberships.map((membership) => (
                        <option key={membership.id} value={membership.institution.id}>
                          {membership.institution.name} · {membership.role.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Session" />
            <CardBody>
              <p className="mb-3 text-xs text-ink-muted">
                Your identity comes from a verified session cookie; the institution comes from your membership.
              </p>
              <form action="/api/auth/sign-out" method="post">
                <button
                  type="submit"
                  className="inline-flex items-center rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium text-forest hover:border-critical/60 hover:text-critical"
                >
                  Sign out
                </button>
              </form>
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
