import type { Metadata } from "next";
import Link from "next/link";
import { ListChecks, Plus } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listTasks } from "@/lib/domain/tasks";
import { formatDate } from "@/lib/format";
import { completeTaskFormAction } from "@/app/actions/production";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Production" };

const COLUMNS = [
  { status: "TODO", label: "To do", accent: "border-t-midnight-600" },
  { status: "IN_PROGRESS", label: "In progress", accent: "border-t-info" },
  { status: "BLOCKED", label: "Blocked", accent: "border-t-critical" },
  { status: "COMPLETED", label: "Completed", accent: "border-t-positive" },
] as const;

export default async function ProductionPage({
  searchParams,
}: {
  searchParams: Promise<{ mine?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "task.read")) return <AccessDenied />;

  const params = await searchParams;
  const mine = params.mine === "1";
  const tasks = await listTasks(ctx, { mine });
  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "task.update");
  const canUpdateOwn = can(ctx.membership.role, "task.update_own");

  return (
    <>
      <PageHeader
        eyebrow="Production management"
        title="Production"
        description="Every task the media team must complete, grouped by status. Tasks are linked to the service they support."
        actions={
          <>
            <ButtonLink href={mine ? "/production" : "/production?mine=1"} variant="secondary" size="sm">
              {mine ? "Show all tasks" : "Only my tasks"}
            </ButtonLink>
            {can(ctx.membership.role, "task.create") ? (
              <ButtonLink href="/production/new" variant="gold" size="sm">
                <Plus className="h-4 w-4" /> New task
              </ButtonLink>
            ) : null}
          </>
        }
      />

      {tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListChecks className="h-5 w-5" />}
            title={mine ? "No tasks are assigned to you" : "No production tasks yet"}
            description="Tasks connect service planning to the people and equipment that make it happen."
            action={
              can(ctx.membership.role, "task.create") ? (
                <ButtonLink href="/production/new" variant="gold" size="sm">
                  Create a task
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((column) => {
            const columnTasks = tasks.filter((task) => task.status === column.status);
            return (
              <section key={column.status} className={`card border-t-2 ${column.accent} flex flex-col`}>
                <div className="flex items-center justify-between border-b border-line/70 px-4 py-3">
                  <h2 className="font-display text-base text-midnight">{column.label}</h2>
                  <span className="rounded-full bg-ivory-200/70 px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                    {columnTasks.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2 p-3">
                  {columnTasks.length === 0 ? (
                    <p className="px-1 py-6 text-center text-xs text-ink-soft">Nothing here.</p>
                  ) : (
                    columnTasks.map((task) => {
                      const overdue =
                        task.dueAt && task.status !== "COMPLETED" && new Date(task.dueAt).getTime() < Date.now();
                      const canComplete =
                        task.status !== "COMPLETED" &&
                        (canManage ||
                          (canUpdateOwn && task.assigneeMembershipId === ctx.membership.id));
                      return (
                        <article
                          key={task.id}
                          className="rounded-xl border border-line bg-white p-3 shadow-sm transition-colors hover:border-gold/60"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <StatusPill value={task.priority} />
                            {task.dueAt ? (
                              <span className={`text-[11px] ${overdue ? "font-medium text-critical" : "text-ink-soft"}`}>
                                {formatDate(task.dueAt, timeZone)}
                              </span>
                            ) : null}
                          </div>
                          <Link
                            href={`/production/${task.id}`}
                            className="mt-2 block text-sm font-medium leading-snug text-ink hover:underline"
                          >
                            {task.title}
                          </Link>
                          <p className="mt-1 text-xs text-ink-muted">
                            {task.service ? (
                              <Link href={`/services/${task.service.id}`} className="hover:underline">
                                {task.service.title}
                              </Link>
                            ) : (
                              "No service"
                            )}
                          </p>
                          <p className="mt-1 text-xs text-ink-soft">
                            {task.assigneeVolunteer?.fullName ??
                              task.assigneeMembership?.user.displayName ??
                              "Unassigned"}
                            {task.department ? ` · ${task.department.name}` : ""}
                          </p>
                          {canComplete ? (
                            <form action={completeTaskFormAction} className="mt-2">
                              <input type="hidden" name="taskId" value={task.id} />
                              <button
                                type="submit"
                                className="text-[11px] font-medium text-positive underline decoration-positive/40 underline-offset-4 hover:decoration-positive"
                              >
                                Mark complete
                              </button>
                            </form>
                          ) : null}
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Card className="mt-6">
        <CardBody className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span>
            {tasks.length} tasks · {tasks.filter((task) => task.status === "COMPLETED").length} completed
          </span>
          <span>
            {tasks.filter((task) => task.dueAt && task.status !== "COMPLETED" && new Date(task.dueAt) < new Date()).length}{" "}
            overdue
          </span>
        </CardBody>
      </Card>
    </>
  );
}
