import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      app: "church-media-os",
      database: "reachable",
      time: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { status: "degraded", app: "church-media-os", database: "unreachable", time: new Date().toISOString() },
      { status: 503 },
    );
  }
}
