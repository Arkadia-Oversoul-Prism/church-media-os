"use client";

import { useEffect, useState } from "react";
import { getApps, initializeApp, type FirebaseOptions } from "firebase/app";
import { getAuth } from "firebase/auth";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, KeyValue } from "@/components/ui/misc";
import {
  describeDiscovery,
  describeHealth,
  describeMissingIdentity,
  describeTokenFailure,
  type HealthState,
  type PanelState,
  type TransportOutcome,
} from "@/lib/integration/arkadia/panel";

const DISCOVERY_PATH = "/api/integration/arkadia/discovery";
const HEALTH_PATH = "/api/integration/arkadia/health";

async function fetchOutcome(path: string, init?: RequestInit): Promise<TransportOutcome> {
  try {
    const response = await fetch(path, { cache: "no-store", ...init });
    try {
      return { transport: "response", status: response.status, body: await response.json() };
    } catch {
      return { transport: "error" };
    }
  } catch {
    return { transport: "error" };
  }
}

type Loaded = { phase: "loading" } | { phase: "settled"; panel: PanelState; health: HealthState };

const LIFECYCLE_TONE: Record<string, BadgeTone> = { ACTIVE: "positive", SUSPENDED: "critical" };
const INSTALLATION_TONE: Record<string, BadgeTone> = {
  ENABLED: "positive",
  SUSPENDED: "caution",
  REVOKED: "critical",
};

export function ArkadiaIntegrationPanel({
  firebaseConfig,
  sessionKind,
}: {
  firebaseConfig: FirebaseOptions | null;
  sessionKind: "firebase" | "demo";
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;

    function settle(panel: PanelState, health: HealthState = { kind: "unreported" }) {
      if (!cancelled) setLoaded({ phase: "settled", panel, health });
    }

    async function run() {
      setLoaded({ phase: "loading" });

      if (sessionKind === "demo") {
        settle(describeMissingIdentity("DEMO_SESSION"));
        return;
      }
      if (!firebaseConfig) {
        settle(describeMissingIdentity("NO_CLIENT_CONFIG"));
        return;
      }

      // CONTRACT-02 §4.2: the browser presents its own short-lived ID token. The
      // product keeps no copy of it, so it cannot be forwarded from the session.
      let token: string | null = null;
      let unresolved: PanelState | null = null;
      try {
        const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
        const auth = getAuth(app);
        await auth.authStateReady();
        const user = auth.currentUser;
        if (!user) {
          unresolved = describeMissingIdentity("NO_SESSION");
        } else {
          try {
            token = await user.getIdToken();
          } catch {
            unresolved = describeTokenFailure();
          }
        }
      } catch {
        unresolved = describeTokenFailure();
      }

      if (!token) {
        settle(unresolved ?? describeTokenFailure());
        return;
      }

      const [discovery, health] = await Promise.all([
        fetchOutcome(DISCOVERY_PATH, { headers: { Authorization: `Bearer ${token}` } }),
        fetchOutcome(HEALTH_PATH),
      ]);
      settle(describeDiscovery(discovery), describeHealth(health));
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [firebaseConfig, sessionKind, attempt]);

  return (
    <Card>
      <CardHeader
        title="Arkadia One"
        description="Read-only. Shows which Arkadia workspaces this institution can see and whether Church Media OS is installed there. Nothing on this panel grants access."
        action={
          <Button variant="secondary" size="sm" onClick={() => setAttempt((value) => value + 1)}>
            Refresh
          </Button>
        }
      />
      <CardBody className="space-y-4">
        {loaded.phase === "loading" ? (
          <p className="text-sm text-ink-muted" role="status">
            Reading your Arkadia workspaces…
          </p>
        ) : (
          <PanelBody state={loaded.panel} />
        )}
        <HealthFooter health={loaded.phase === "settled" ? loaded.health : { kind: "unreported" }} />
      </CardBody>
    </Card>
  );
}

function PanelBody({ state }: { state: PanelState }) {
  if (state.availability === "READY") {
    const { discovery, integratedCount } = state;
    return (
      <>
        <Alert tone={integratedCount > 0 ? "success" : "info"} title={state.headline}>
          {state.detail}
        </Alert>

        <dl className="divide-y divide-line/70">
          <KeyValue label="Arkadia identity">
            <span className="font-mono text-xs">{discovery.subjectRef}</span>
          </KeyValue>
          <KeyValue label="Identity provider">{discovery.provider}</KeyValue>
          <KeyValue label="Email">
            {discovery.email ?? "Not reported"}
            {discovery.email ? (
              <span className="ml-2 text-xs text-ink-soft">{discovery.emailVerified ? "verified" : "unverified"}</span>
            ) : null}
          </KeyValue>
          <KeyValue label="Product membership">
            {discovery.productRole} · {discovery.institutionName}
          </KeyValue>
          <KeyValue label="Consumed contract version">{discovery.contractVersion}</KeyValue>
        </dl>

        {discovery.truncated ? (
          <Alert tone="warning">
            More organisation workspaces exist than this panel reads. Only the first 25 were checked.
          </Alert>
        ) : null}

        <ul className="divide-y divide-line/70 border-t border-line/70">
          {discovery.workspaces.length === 0 ? (
            <li className="py-3 text-sm text-ink-muted">Arkadia returned no workspaces for this identity.</li>
          ) : (
            discovery.workspaces.map((workspace) => (
              <li key={workspace.workspaceId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{workspace.displayName}</p>
                    <p className="text-xs text-ink-muted">
                      {workspace.workspaceType === "PERSONAL" ? "Personal workspace" : "Organisation workspace"} · you
                      are {workspace.callerRole.toLowerCase()} ({workspace.callerStatus.toLowerCase()})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={LIFECYCLE_TONE[workspace.lifecycle] ?? "neutral"}>{workspace.lifecycle}</Badge>
                    {workspace.installationState ? (
                      <Badge tone={INSTALLATION_TONE[workspace.installationState] ?? "neutral"}>
                        {workspace.installationState}
                      </Badge>
                    ) : (
                      <Badge tone="muted">No installation</Badge>
                    )}
                    {workspace.integrated ? <Badge tone="positive">Integrated</Badge> : null}
                  </div>
                </div>
              </li>
            ))
          )}
        </ul>
      </>
    );
  }

  const tone = state.availability === "UNAVAILABLE" || state.availability === "NO_IDENTITY" ? "warning" : "error";
  return (
    <Alert tone={tone} title={state.headline}>
      <p>{state.detail}</p>
      {"code" in state ? <p className="mt-1 font-mono text-xs">{state.code}</p> : null}
      {"requestId" in state && state.requestId ? (
        <p className="mt-1 font-mono text-xs">request {state.requestId}</p>
      ) : null}
    </Alert>
  );
}

function HealthFooter({ health }: { health: HealthState }) {
  return (
    <dl className="divide-y divide-line/70 border-t border-line/70 pt-2">
      <KeyValue label="Operator health">
        {health.kind === "reported" ? (
          <>
            {health.status}
            {health.platformOrigin ? <span className="ml-2 font-mono text-xs">{health.platformOrigin}</span> : null}
            <span className="ml-2 text-xs text-ink-soft">contract {health.contractVersion}</span>
          </>
        ) : (
          <span className="text-ink-soft">Health was not reported by this deployment.</span>
        )}
      </KeyValue>
    </dl>
  );
}
