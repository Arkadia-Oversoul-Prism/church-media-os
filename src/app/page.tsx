import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/context";

export default async function RootPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  redirect(viewer.membership ? "/overview" : "/access-pending");
}
