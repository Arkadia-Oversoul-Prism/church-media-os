import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { verifyFirebaseIdToken } from "@/lib/auth/firebase-token";
import { createArkadiaClient } from "./client";
import { discover, type DiscoveryDependencies } from "./discovery";
import { findActiveProductMembership } from "./membership";

const NO_STORE = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

export function integrationDependencies(): DiscoveryDependencies {
  return {
    client: createArkadiaClient({ baseUrl: env.arkadiaPlatformBaseUrl() }),
    verifyToken: async (token: string) => {
      const claims = await verifyFirebaseIdToken(token, env.firebaseProjectId());
      return claims ? { uid: claims.uid } : null;
    },
    findProductMembership: findActiveProductMembership,
  };
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Read-only Arkadia discovery for the calling user.
 *
 * The Firebase ID token is presented directly by the browser (CONTRACT-02 §4.1):
 * the product keeps no long-lived copy of it, so there is nothing to forward from
 * a stored session. The token authenticates the caller to both the product and
 * the platform; it never carries product authority.
 */
export async function handleDiscovery(request: Request, deps: DiscoveryDependencies) {
  const outcome = await discover(deps, bearerToken(request));

  if (!outcome.ok) {
    return NextResponse.json(
      {
        error: {
          code: outcome.code,
          message: "Arkadia workspace discovery is unavailable for this caller.",
          request_id: outcome.request_id,
        },
      },
      { status: outcome.status, headers: NO_STORE },
    );
  }

  return NextResponse.json({ integration: outcome.data }, { status: 200, headers: NO_STORE });
}
