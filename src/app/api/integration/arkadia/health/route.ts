import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { ARKADIA_CONTRACT_VERSION, ARKADIA_PRODUCT_ID } from "@/lib/integration/arkadia/contract";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/** Origin only: a configured base URL may legitimately carry a path, never a credential. */
function configuredOrigin(baseUrl: string): string | null {
  if (!baseUrl) return null;
  try {
    const parsed = new URL(baseUrl);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

/**
 * Operator-visible integration health (CONTRACT-02 §8.10).
 *
 * Reports configuration state only. It performs no outbound request, so reading it
 * can never be mistaken for a reachability proof, and it returns no credential,
 * no token and no caller identity.
 */
export async function GET() {
  const baseUrl = env.arkadiaPlatformBaseUrl();
  return NextResponse.json(
    {
      integration: "arkadia-one",
      product_id: ARKADIA_PRODUCT_ID,
      consumed_contract_version: ARKADIA_CONTRACT_VERSION,
      configured: baseUrl.length > 0,
      platform_origin: configuredOrigin(baseUrl),
      status: baseUrl.length > 0 ? "CONFIGURED" : "NOT_CONFIGURED",
    },
    { status: 200, headers: NO_STORE },
  );
}
