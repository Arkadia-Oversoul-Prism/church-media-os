import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { setFirebaseSession } from "@/lib/auth/session";
import { verifyFirebaseIdToken } from "@/lib/auth/firebase-token";

export async function POST(request: Request) {
  const projectId = env.firebaseProjectId();
  if (!projectId) {
    return NextResponse.json(
      { error: "Firebase project configuration is missing on this deployment." },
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

  const identity = await verifyFirebaseIdToken(idToken, projectId);
  if (!identity) {
    return NextResponse.json({ error: "That sign-in could not be verified. Try again." }, { status: 401 });
  }

  try {
    await setFirebaseSession(identity);
  } catch {
    return NextResponse.json({ error: "A secure application session could not be created." }, { status: 503 });
  }

  return NextResponse.json({ ok: true });
}
