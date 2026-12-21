"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getApps, initializeApp, type FirebaseOptions } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";

const DEMO_ROLES = [
  { value: "OWNER", label: "Owner", hint: "Full institutional control" },
  { value: "ADMIN", label: "Administrator", hint: "Operational administration" },
  { value: "DEPARTMENT_LEAD", label: "Department Lead", hint: "Media department operations" },
  { value: "VOLUNTEER", label: "Volunteer", hint: "Own assignments and progress" },
  { value: "VIEWER", label: "Viewer", hint: "Read-only access" },
];

export function SignInPanel({
  firebaseConfig,
  configError,
  demoEnabled,
  demoRequiresCode,
}: {
  firebaseConfig: FirebaseOptions | null;
  configError: string | null;
  demoEnabled: boolean;
  demoRequiresCode: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("OWNER");
  const [accessCode, setAccessCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"firebase" | "demo" | null>(null);

  async function handleFirebaseSignIn(event: React.FormEvent) {
    event.preventDefault();
    if (!firebaseConfig) return;
    setError(null);
    setPending("firebase");
    try {
      const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
      const credential = await signInWithEmailAndPassword(getAuth(app), email, password);
      const idToken = await credential.user.getIdToken();
      const response = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Sign-in could not be completed.");
      }
      router.replace("/overview");
      router.refresh();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Sign-in failed.";
      setError(
        message.includes("auth/invalid-credential") || message.includes("auth/wrong-password")
          ? "That email and password combination is not recognised."
          : message,
      );
      setPending(null);
    }
  }

  async function handleDemoSignIn(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPending("demo");
    try {
      const response = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, accessCode }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Demonstration sign-in could not be completed.");
      }
      router.replace("/overview");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Demonstration sign-in failed.");
      setPending(null);
    }
  }

  return (
    <div className="space-y-6">
      {error ? <Alert tone="error">{error}</Alert> : null}

      {configError ? (
        <Alert tone="error" title="Institutional sign-in is unavailable">
          This deployment&apos;s identity configuration could not be verified. Contact your administrator.
        </Alert>
      ) : null}

      {firebaseConfig ? (
        <form onSubmit={handleFirebaseSignIn} className="space-y-4">
          <Field label="Email address" htmlFor="email" required>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="media@yourchurch.org"
            />
          </Field>
          <Field label="Password" htmlFor="password" required>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" className="w-full" disabled={pending !== null}>
            {pending === "firebase" ? "Signing in…" : "Sign in"}
          </Button>
          <p className="text-xs text-ink-soft">
            Accounts are provisioned by an institution administrator. There is no public registration.
          </p>
        </form>
      ) : configError ? null : (
        <Alert tone="warning" title="Institutional sign-in is unavailable">
          {demoEnabled
            ? "Institutional sign-in has not been enabled on this deployment. Use the isolated demonstration entrance below."
            : "Institutional sign-in has not been enabled on this deployment. Contact your administrator."}
        </Alert>
      )}

      {demoEnabled ? (
        <div className="border-t border-line pt-6">
          <p className="eyebrow mb-2">Demonstration mode</p>
          <p className="mb-4 text-sm text-ink-muted">
            Enter the seeded demonstration institution as one of its roles. This mode signs in to isolated
            demonstration records and is disabled unless explicitly enabled on the server.
          </p>
          <form onSubmit={handleDemoSignIn} className="space-y-4">
            <Field label="Demonstration role" htmlFor="demo-role">
              <Select id="demo-role" value={role} onChange={(event) => setRole(event.target.value)}>
                {DEMO_ROLES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label} — {option.hint}
                  </option>
                ))}
              </Select>
            </Field>
            {demoRequiresCode ? (
              <Field label="Demonstration access code" htmlFor="demo-code" required>
                <Input
                  id="demo-code"
                  name="accessCode"
                  type="password"
                  value={accessCode}
                  onChange={(event) => setAccessCode(event.target.value)}
                  required
                />
              </Field>
            ) : null}
            <Button type="submit" variant="brass" className="w-full" disabled={pending !== null}>
              {pending === "demo" ? "Opening demonstration…" : "Enter demonstration"}
            </Button>
          </form>
        </div>
      ) : null}

      <p className="text-xs text-ink-soft">
        Setting up a new institution?{" "}
        <a className="font-medium text-forest underline decoration-brass underline-offset-4" href="/setup">
          Use the bootstrap page
        </a>
        . It requires the server-side setup secret.
      </p>
    </div>
  );
}
