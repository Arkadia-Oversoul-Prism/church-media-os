import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/context";
import { demoAccessCodeRequired, demoAuthEnabled } from "@/lib/auth/demo";
import { firebaseIdentityConfig } from "@/lib/env";
import { SignInPanel } from "@/components/auth/sign-in-panel";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  const viewer = await getViewer();
  if (viewer) redirect(viewer.membership ? "/overview" : "/access-pending");

  const identityConfig = firebaseIdentityConfig();
  const configError = identityConfig.ok
    ? null
    : identityConfig.code === "client-incomplete"
      ? null
      : identityConfig.code === "server-project-missing"
        ? "Firebase sign-in is disabled: FIREBASE_PROJECT_ID is not set on the server."
        : "Firebase sign-in is disabled: the browser configuration and the server verifier do not identify the same Firebase project.";

  return (
    <main className="min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      <section className="relative flex flex-col justify-between bg-forest px-6 py-10 text-ivory-100 md:px-12 md:py-14">
        <div className="flex items-center justify-between gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-brass/60 font-display text-base text-brass">
            CM
          </span>
          <div>
            <p className="font-display text-lg leading-none text-ivory-50">Church Media OS</p>
            <p className="mt-1 text-[10px] uppercase tracking-label text-ivory-300/60">Operations system</p>
          </div>
          <a
            href="#institutional-access"
            className="rounded-md border border-ivory-300/25 px-3 py-2 text-[11px] uppercase tracking-label text-ivory-200 hover:border-brass hover:text-brass lg:hidden"
          >
            Sign in
          </a>
        </div>

        <div className="my-12 max-w-xl">
          <p className="text-[11px] uppercase tracking-label text-brass">For the media department</p>
          <h1 className="mt-4 font-display text-4xl leading-[1.1] text-ivory-50 md:text-5xl">
            Run the service,
            <br />
            not the spreadsheet.
          </h1>
          <p className="mt-5 text-sm leading-relaxed text-ivory-300/75">
            One operational home for services, production tasks, equipment custody, volunteers, media and the
            institutional archive — built for churches that treat media as a serious ministry.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-ivory-300/80">
            <li className="flex gap-3">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-brass" />
              Service readiness: tasks, volunteers and equipment connected in one view.
            </li>
            <li className="flex gap-3">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-brass" />
              Equipment stewardship with preserved custody and maintenance history.
            </li>
            <li className="flex gap-3">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-brass" />
              Media lifecycle from original to approved, published and archived.
            </li>
          </ul>
        </div>

        <p className="text-xs text-ivory-300/50">
          A standalone product. No dependency on any other ministry system.
        </p>
      </section>

      <section id="institutional-access" className="flex scroll-mt-4 items-center justify-center px-5 py-12 md:px-10">
        <div className="w-full max-w-md">
          <p className="eyebrow">Institutional access</p>
          <h2 className="mt-2 font-display text-3xl text-forest">Sign in</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Your institution is resolved from your membership record after your identity is verified.
          </p>
          <div className="mt-8">
            <SignInPanel
              firebaseConfig={identityConfig.ok ? identityConfig.client : null}
              configError={configError}
              demoEnabled={demoAuthEnabled()}
              demoRequiresCode={demoAccessCodeRequired()}
            />
          </div>
        </div>
      </section>
    </main>
  );
}
