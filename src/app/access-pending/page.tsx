import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/context";
import { Card, CardBody } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Access pending" };

export default async function AccessPendingPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  if (viewer.membership) redirect("/overview");

  return (
    <main className="flex min-h-screen items-center justify-center bg-midnight px-4 py-10">
      <Card className="w-full max-w-lg">
        <CardBody className="py-8">
          <p className="eyebrow">Membership required</p>
          <h1 className="mt-2 font-display text-3xl text-midnight">Your account is not yet attached to an institution.</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">
            You are signed in as <span className="font-medium text-ink">{viewer.user.email}</span>. An institution
            owner or administrator must create a membership for this identity before institutional records become
            available.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">
            If you are setting up a new institution, use the bootstrap page with the server-side setup secret.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <ButtonLink href="/setup" variant="gold">
              Institution setup
            </ButtonLink>
            <form action="/api/auth/sign-out" method="post">
              <button
                type="submit"
                className="inline-flex items-center rounded-lg border border-line bg-ivory-50 px-4 py-2 text-sm font-medium text-midnight hover:border-gold/70"
              >
                Sign out
              </button>
            </form>
          </div>
          <p className="mt-6 text-xs text-ink-soft">
            <Link className="underline decoration-gold underline-offset-4" href="/sign-in">
              Return to sign in
            </Link>
          </p>
        </CardBody>
      </Card>
    </main>
  );
}
