import { NextResponse } from "next/server";
import { firebaseIdentityConfig } from "@/lib/env";
import { createFirebaseSessionCookie } from "@/lib/auth/session";
import { verifyFirebaseIdToken } from "@/lib/auth/firebase-token";

export async function POST(request: Request) {
  const config = firebaseIdentityConfig();
  if (!config.ok) {
    console.error(`[auth] Firebase identity configuration rejected: ${config.detail}`);
    return NextResponse.json(
      { error: "Firebase identity configuration is invalid on this deployment." },
      { status: 503 },
    );
  }

  let idToken = "";
  try {
    const body = (await request.json()) as { idToken?: unknown };
    idToken = typeof body.idToken === "string" ? body.idToken : "";
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!idToken) {
    return NextResponse.json({ error: "A Firebase ID token is required." }, { status: 400 });
  }

  const identity = await verifyFirebaseIdToken(idToken, config.projectId);
  if (!identity) {
    return NextResponse.json({ error: "That sign-in could not be verified. Try again." }, { status: 401 });
  }

  try {
    const response = NextResponse.json({ ok: true });
    const cookie = createFirebaseSessionCookie(identity);
    response.cookies.set(cookie.name, cookie.value, cookie.options);
    console.info("[auth-session] response_cookie_set", {
      name: cookie.name,
      httpOnly: cookie.options.httpOnly,
      secure: cookie.options.secure,
      sameSite: cookie.options.sameSite,
      path: cookie.options.path,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "A secure application session could not be created." }, { status: 503 });
  }
}
