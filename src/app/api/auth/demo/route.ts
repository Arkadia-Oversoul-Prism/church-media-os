import { NextResponse } from "next/server";
import type { RoleKey } from "@prisma/client";
import { prisma } from "@/lib/db";
import { demoAccessCodeMatches, demoAccessCodeRequired, demoAuthEnabled } from "@/lib/auth/demo";
import { setDemoSession } from "@/lib/auth/session";

const ALLOWED_ROLES: RoleKey[] = ["OWNER", "ADMIN", "DEPARTMENT_LEAD", "VOLUNTEER", "VIEWER"];

export async function POST(request: Request) {
  if (!demoAuthEnabled()) {
    return NextResponse.json(
      { error: "Demonstration sign-in is disabled on this deployment." },
      { status: 403 },
    );
  }

  let body: { role?: unknown; accessCode?: unknown };
  try {
    body = (await request.json()) as { role?: unknown; accessCode?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const role = typeof body.role === "string" ? (body.role as RoleKey) : null;
  if (!role || !ALLOWED_ROLES.includes(role)) {
    return NextResponse.json({ error: "Choose a demonstration role." }, { status: 400 });
  }

  if (demoAccessCodeRequired()) {
    const code = typeof body.accessCode === "string" ? body.accessCode : "";
    if (!demoAccessCodeMatches(code)) {
      return NextResponse.json({ error: "The demonstration access code is incorrect." }, { status: 401 });
    }
  }

  const membership = await prisma.membership.findFirst({
    where: {
      status: "ACTIVE",
      institution: { isDemo: true, slug: "kingdom-life-christian-centre-demo" },
      role: { key: role },
      user: { firebaseUid: { startsWith: "demo:" } },
    },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });

  if (!membership) {
    return NextResponse.json(
      { error: "No demonstration identity exists for that role. Run the seed script first." },
      { status: 404 },
    );
  }

  await setDemoSession(membership.user.firebaseUid);
  return NextResponse.json({ ok: true, role });
}
