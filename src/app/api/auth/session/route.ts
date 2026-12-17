import { NextResponse } from "next/server";
import { firebaseAdminConfigured } from "@/lib/auth/firebase-admin";
import { setFirebaseSession } from "@/lib/auth/session";

export async function POST(request: Request) {
  if (!firebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase authentication is not configured on this deployment." },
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

  try {
    await setFirebaseSession(idToken);
  } catch {
    return NextResponse.json({ error: "That sign-in could not be verified. Try again." }, { status: 401 });
  }

  return NextResponse.json({ ok: true });
}
