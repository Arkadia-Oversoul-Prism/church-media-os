import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { resolveDatabaseUrl } from "@/lib/db/safety";
import { env } from "@/lib/env";
import { readSession, SESSION_COOKIE, type SessionIdentity } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

type Check = "ok" | "missing" | "error" | "not-checked";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow" },
  });
}

/**
 * Read-only production diagnostic. Reports configuration source and coarse
 * health states only; never returns credentials, cookie contents, UID or email.
 */
export async function GET() {
  const result: {
    diagnostic: string;
    databaseConfig: { source: string; databaseName: string | null; authSecretConfigured: boolean };
    database: { connection: Check; userTable: Check; userLookup: Check; membershipLookup: Check };
    session: { cookiePresent: boolean; signedSession: Check; provider: "firebase" | "demo" | null };
  } = {
    diagnostic: "church-media-os-auth-db-v1",
    databaseConfig: {
      source: process.env.CHURCH_MEDIA_OS_DATABASE_URL?.trim()
        ? "CHURCH_MEDIA_OS_DATABASE_URL"
        : process.env.DATABASE_URL
          ? "DATABASE_URL"
          : "none",
      databaseName: null,
      authSecretConfigured: env.authSecret().length >= 32,
    },
    database: {
      connection: "not-checked",
      userTable: "not-checked",
      userLookup: "not-checked",
      membershipLookup: "not-checked",
    },
    session: { cookiePresent: false, signedSession: "missing", provider: null },
  };

  let prismaClient: typeof import("@/lib/db").prisma | null = null;
  try {
    const selectedUrl = resolveDatabaseUrl();
    result.databaseConfig.databaseName = new URL(selectedUrl).pathname.replace(/^\\//, "").split("?")[0] || null;

    // Import lazily: @/lib/db validates the selected database URL at module
    // initialization. A static import would prevent this route from reporting
    // invalid database configuration because the route would fail to load.
    const database = await import("@/lib/db");
    prismaClient = database.prisma;

    const tables = await prismaClient.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'User'
      LIMIT 1
    `;
    result.database.connection = "ok";
    result.database.userTable = tables.length ? "ok" : "missing";
  } catch (error) {
    result.database.connection = "error";
    if (result.databaseConfig.databaseName) result.database.userTable = "error";
    console.error("[auth-diagnostic] database probe failed", {
      code: typeof error === "object" && error && "code" in error ? String(error.code) : "unknown",
    });
  }

  const cookieStore = await cookies();
  result.session.cookiePresent = Boolean(cookieStore.get(SESSION_COOKIE)?.value);

  let identity: SessionIdentity | null = null;
  try {
    identity = await readSession();
    if (identity) {
      result.session.signedSession = "ok";
      result.session.provider = identity.provider;
    } else {
      result.session.signedSession = result.session.cookiePresent ? "error" : "missing";
    }
  } catch {
    result.session.signedSession = "error";
  }

  if (prismaClient && result.database.userTable === "ok" && identity?.provider === "firebase") {
    try {
      const user = await prismaClient.user.findUnique({
        where: { firebaseUid: identity.uid },
        select: { id: true },
      });
      result.database.userLookup = user ? "ok" : "missing";
      if (user) {
        const count = await prismaClient.membership.count({
          where: { userId: user.id, status: "ACTIVE" },
        });
        result.database.membershipLookup = count > 0 ? "ok" : "missing";
      } else {
        result.database.membershipLookup = "not-checked";
      }
    } catch (error) {
      result.database.userLookup = "error";
      result.database.membershipLookup = "not-checked";
      console.error("[auth-diagnostic] identity lookup failed", {
        code: typeof error === "object" && error && "code" in error ? String(error.code) : "unknown",
      });
    }
  }

  return response(result, result.database.connection === "error" ? 503 : 200);
}
