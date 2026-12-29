import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSigningContext, signFirebaseToken } from "../helpers/firebase";
import { createFixture, type Fixture } from "../helpers/fixture";
import { handleDiscovery } from "@/lib/integration/arkadia/handler";
import { createArkadiaClient } from "@/lib/integration/arkadia/client";
import { verifyFirebaseIdToken } from "@/lib/auth/firebase-token";
import { findActiveProductMembership } from "@/lib/integration/arkadia/membership";
import type { DiscoveryDependencies } from "@/lib/integration/arkadia/discovery";

/**
 * The discovery surface against real product state: real PostgreSQL membership
 * rows through Prisma, a real signing key, and a real HTTP platform.
 */
const PROJECT_ID = "church-media-os";
const PLATFORM = "/api/platform/v1";
const PRODUCT = "church-media-os";

let fixture: Fixture;
let server: Server;
let baseUrl = "";
let requested: string[] = [];

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

beforeAll(async () => {
  fixture = await createFixture();

  server = createServer((req, res) => {
    const path = req.url ?? "";
    requested.push(path);
    if (path === `${PLATFORM}/me`) {
      json(res, 200, {
        subject: { subject_ref: "firebase:uid", provider: "firebase", email: null, email_verified: false },
        contract_version: "1",
      });
      return;
    }
    if (path === `${PLATFORM}/me/workspaces`) {
      json(res, 200, {
        items: [
          {
            id: "ws-integrated",
            workspace_type: "ORGANISATION",
            display_name: "Calvary",
            lifecycle: "ACTIVE",
            membership: { role: "MEMBER", status: "ACTIVE" },
          },
        ],
        contract_version: "1",
      });
      return;
    }
    if (path === `${PLATFORM}/organisation-workspaces/ws-integrated/product-installations/${PRODUCT}`) {
      json(res, 200, { installation: { id: "inst-1", product_id: PRODUCT, state: "ENABLED" }, contract_version: "1" });
      return;
    }
    json(res, 404, { detail: { code: "WORKSPACE_NOT_FOUND", message: "not found" } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

function dependencies(signing: ReturnType<typeof createSigningContext>): DiscoveryDependencies {
  return {
    client: createArkadiaClient({ baseUrl, requestId: () => "test-request" }),
    verifyToken: async (token: string) => {
      const claims = await verifyFirebaseIdToken(token, PROJECT_ID, signing.certFetcher);
      return claims ? { uid: claims.uid } : null;
    },
    findProductMembership: findActiveProductMembership,
  };
}

function request(token?: string) {
  return new Request("http://localhost/api/integration/arkadia/discovery", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

describe("Arkadia discovery route", () => {
  it("answers 401 with a distinct code when no token is presented", async () => {
    const signing = createSigningContext();
    const response = await handleDiscovery(request(), dependencies(signing));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "TOKEN_REQUIRED" } });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(requested).toHaveLength(0);
  });

  it("answers 401 when the token does not verify", async () => {
    const signing = createSigningContext();
    const response = await handleDiscovery(request("header.payload.signature"), dependencies(signing));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "TOKEN_INVALID" } });
  });

  it("answers 403 for a verified caller who holds no Church Media OS membership", async () => {
    requested = [];
    const signing = createSigningContext();
    const token = signFirebaseToken(signing.privateKey, signing.kid, {
      projectId: PROJECT_ID,
      uid: "firebase-uid-without-membership",
    });

    const response = await handleDiscovery(request(token), dependencies(signing));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "PRODUCT_MEMBERSHIP_REQUIRED" } });
    // The product gate precedes every platform call.
    expect(requested).toHaveLength(0);
  });

  it("discovers workspaces for a real member of the fixture institution", async () => {
    requested = [];
    const signing = createSigningContext();
    const token = signFirebaseToken(signing.privateKey, signing.kid, {
      projectId: PROJECT_ID,
      uid: fixture.ctx.OWNER.user.firebaseUid,
    });

    const response = await handleDiscovery(request(token), dependencies(signing));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.integration.product).toMatchObject({
      product_id: PRODUCT,
      institution_id: fixture.institutionId,
      role: "OWNER",
    });
    expect(body.integration.identity.subject_ref).toBe("firebase:uid");
    expect(body.integration.workspaces).toEqual([
      expect.objectContaining({ workspace_id: "ws-integrated", integrated: true }),
    ]);
    expect(requested).toEqual([
      `${PLATFORM}/me`,
      `${PLATFORM}/me/workspaces`,
      `${PLATFORM}/organisation-workspaces/ws-integrated/product-installations/${PRODUCT}`,
    ]);
  });
});
