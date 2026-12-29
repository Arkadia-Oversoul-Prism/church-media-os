/**
 * Read-only proof that the Church Media OS adapter can reach an Arkadia One
 * deployment and resolve the calling user's workspaces and installation state.
 *
 * This tool performs GET requests only. It does not create, install, revoke,
 * suspend or map anything, and it never prints the bearer token.
 *
 * Usage:
 *   ARKADIA_PLATFORM_BASE_URL=https://<arkadia-origin> \
 *   FIREBASE_PROJECT_ID=<firebase-project> \
 *   ARKADIA_ID_TOKEN=<firebase id token for the caller> \
 *   npx tsx scripts/arkadia-integration-proof.ts [--json]
 *
 * Only for a development platform running with token verification disabled may
 * the caller pass ARKADIA_PROOF_ACCEPT_UNVERIFIED=1, which skips signature
 * verification and prints a warning. It exists so the adapter can be exercised
 * against a local platform without a live Firebase session; it must never be set
 * against a production deployment.
 */
import { createArkadiaClient } from "../src/lib/integration/arkadia/client";
import { discover, type DiscoveryDependencies } from "../src/lib/integration/arkadia/discovery";
import { verifyFirebaseIdToken } from "../src/lib/auth/firebase-token";

function requireEnv(name: string): string {
  const value = (process.env[name] ?? "").trim();
  if (!value) {
    console.error(`[proof] ${name} is required.`);
    process.exit(2);
  }
  return value;
}

async function main() {
  const baseUrl = requireEnv("ARKADIA_PLATFORM_BASE_URL");
  const token = requireEnv("ARKADIA_ID_TOKEN");
  const acceptUnverified = process.env.ARKADIA_PROOF_ACCEPT_UNVERIFIED === "1";

  let verifyToken: DiscoveryDependencies["verifyToken"];
  if (acceptUnverified) {
    console.warn("[proof] WARNING: signature verification disabled for this run (development only).");
    verifyToken = async (value: string) => {
      const payload = value.split(".")[1];
      if (!payload) return null;
      try {
        const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
        const uid = typeof claims.sub === "string" ? claims.sub : typeof claims.user_id === "string" ? claims.user_id : null;
        return uid ? { uid } : null;
      } catch {
        return null;
      }
    };
  } else {
    const projectId = requireEnv("FIREBASE_PROJECT_ID");
    verifyToken = async (value: string) => {
      const claims = await verifyFirebaseIdToken(value, projectId);
      return claims ? { uid: claims.uid } : null;
    };
  }

  const outcome = await discover(
    {
      client: createArkadiaClient({ baseUrl }),
      verifyToken,
      // The proof is about the platform leg. Product membership is deliberately
      // assumed here and is proven separately by the product's own test suite.
      findProductMembership: async () => ({
        membership_id: "proof",
        role: "PROOF",
        institution_id: "proof",
        institution_name: "proof",
      }),
    },
    token,
  );

  if (!outcome.ok) {
    console.error(`[proof] FAILED: ${outcome.code} (surface status ${outcome.status})`);
    process.exit(1);
  }

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(outcome.data, null, 2));
    return;
  }

  console.log(`[proof] contract version ${outcome.data.contract_version}`);
  console.log(`[proof] subject ${outcome.data.identity.subject_ref} (${outcome.data.identity.provider})`);
  for (const workspace of outcome.data.workspaces) {
    const installation = workspace.installation ? workspace.installation.state : "NOT_INSTALLED";
    console.log(
      `[proof] ${workspace.workspace_type.padEnd(12)} ${workspace.workspace_id} lifecycle=${workspace.lifecycle} ` +
        `role=${workspace.caller_role} installation=${installation} integrated=${workspace.integrated}`,
    );
  }
  if (outcome.data.truncated) console.log("[proof] NOTE: workspace list was truncated at the adapter bound.");
  console.log(`[proof] request id ${outcome.data.request_id ?? "none"}`);
}

main().catch((error: unknown) => {
  console.error(`[proof] ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
