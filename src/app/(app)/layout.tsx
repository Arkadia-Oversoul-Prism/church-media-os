import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/context";
import { AppShell } from "@/components/shell/app-shell";
import { roleLabel } from "@/lib/domain/settings";
import { formatDate } from "@/lib/format";
import { storageStatus } from "@/lib/storage";

export default async function ApplicationLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  if (!viewer.membership || !viewer.institution) redirect("/access-pending");

  const storage = storageStatus();
  const storageNotice =
    storage.configured && !storage.durable && viewer.membership.role !== "VIEWER" ? storage.message : null;

  return (
    <AppShell
      institution={{
        name: viewer.institution.name,
        location: viewer.institution.location,
        isDemo: viewer.institution.isDemo,
        departmentName: viewer.institution.departmentName,
      }}
      user={{ displayName: viewer.user.displayName, email: viewer.user.email }}
      roleLabel={roleLabel(viewer.membership.role)}
      today={formatDate(new Date(), viewer.institution.timezone)}
      storageNotice={storageNotice}
    >
      {children}
    </AppShell>
  );
}
