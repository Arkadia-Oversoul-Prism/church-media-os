import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/context";
import { readSession } from "@/lib/auth/session";
import { bootstrapConfigured } from "@/lib/domain/bootstrap";
import { bootstrapAction } from "@/app/actions/bootstrap";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Institution setup" };

export default async function SetupPage() {
  const [viewer, identity] = await Promise.all([getViewer(), readSession()]);
  // The first institution owner has a valid Firebase session before an app User exists.
  // Permit that verified identity to reach bootstrap; the bootstrap action independently
  // verifies the same signed session and the server-side setup secret.
  if (!viewer && !identity) redirect("/sign-in");

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 md:px-8">
      <PageHeader
        eyebrow="One-time bootstrap"
        title="Set up an institution"
        description="Bootstrap creates the institution, its system roles, its first department and your OWNER membership. It requires the server-side setup secret and can run only once per institution slug."
        actions={
          <Link className="text-sm text-ink-muted underline decoration-brass underline-offset-4" href="/overview">
            Back to application
          </Link>
        }
      />

      {!bootstrapConfigured() ? (
        <Alert tone="warning" title="Bootstrap is disabled">
          INSTITUTION_SETUP_SECRET must be set to at least 16 characters on the server before this page can create an
          institution.
        </Alert>
      ) : (
        <Card>
          <CardHeader
            title="Institution details"
            description="All values are stored as configuration and can be changed later in Settings."
          />
          <CardBody>
            <ActionForm action={bootstrapAction} submitLabel="Create institution" pendingLabel="Creating…" variant="brass">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="Setup secret" htmlFor="setupSecret" required className="md:col-span-2">
                  <Input id="setupSecret" name="setupSecret" type="password" required autoComplete="off" />
                </Field>
                <Field label="Institution name" htmlFor="name" required>
                  <Input id="name" name="name" defaultValue="Calvary Baptist Church" required />
                </Field>
                <Field label="Institution slug" htmlFor="slug" required hint="Lowercase, unique, used in URLs.">
                  <Input id="slug" name="slug" defaultValue="calvary-baptist-samarau" required />
                </Field>
                <Field label="Location" htmlFor="location" required>
                  <Input id="location" name="location" defaultValue="Samaru, Zaria" required />
                </Field>
                <Field label="Country" htmlFor="country" required>
                  <Input id="country" name="country" defaultValue="Nigeria" required />
                </Field>
                <Field label="Department name" htmlFor="departmentName" required>
                  <Input id="departmentName" name="departmentName" defaultValue="Media" required />
                </Field>
                <Field label="Currency" htmlFor="currency" required hint="Three-letter ISO code.">
                  <Input id="currency" name="currency" defaultValue="NGN" required />
                </Field>
                <Field label="Timezone" htmlFor="timezone" required className="md:col-span-2">
                  <Input id="timezone" name="timezone" defaultValue="Africa/Lagos" required />
                </Field>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}
    </main>
  );
}
