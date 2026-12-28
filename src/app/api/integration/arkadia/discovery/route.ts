import { handleDiscovery, integrationDependencies } from "@/lib/integration/arkadia/handler";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleDiscovery(request, integrationDependencies());
}
