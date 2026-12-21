import type { Metadata } from "next";
import Link from "next/link";
import type { TaskPriority, TaskStatus } from "@prisma/client";
import { AlertTriangle, ListChecks, Plus, UserRound } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { listTasks } from "@/lib/domain/tasks";
import { listServiceOptions } from "@/lib/domain/services";
import { formatDate, formatServiceLabel, humanize } from "@/lib/format";
import { completeTaskFormAction } from "@/app/actions/production";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Production" };

const COLUMNS = [
  { status: "TODO", label: "To do", accent: "border-t-forest-600" },
  { status: "IN_PROGRESS", label: "In progress", accent: "border-t-info" },
  { status: "BLOCKED", label: "Blocked", accent: "border-t-critical" },
  { status: "COMPLETED", label: "Completed", accent: "border-t-positive" },
] as const;

const STATUSES: Array<TaskStatus | "ALL"> = ["ALL", "TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"];
const PRIORITIES: Array<TaskPriority | "ALL"> = ["ALL", "LOW", "NORMAL", "HIGH", "URGENT"];

export default async function ProductionPage({
  searchParams,
}: {
  searchParams: Promise<{ mine?: string; overdue?: string; status?: string; priority?: string; serviceId?: string }>;
}) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "task.read")) return <AccessDenied />;

  const params = await searchParams;
  const mine = params.mine === "1";
  const overdue = params.overdue === "1";
  const status = (STATUSES.includes(params.status as TaskStatus) ? params.status : "ALL") as TaskStatus | "ALL";
  const priority = (PRIORITIES.includes(params.priority as TaskPriority) ? params.priority : "ALL") as
    | TaskPriority
    | "ALL";
  const serviceId = params.serviceId ?? "";

  const [tasks, services] = await Promise.all([
    listTasks(ctx, { mine, overdue, status, priority, serviceId: serviceId || undefined }),
    listServiceOptions(ctx),
  ]);

  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "task.update");
  const canUpdateOwn = can(ctx.membership.role, "task.update_own");
  const overdueCount = tasks.filter(
    (task) => task.dueAt && task.status !== "COMPLETED" && new Date(task.dueAt) < new Date(),
  ).length;
  const unassigned = tasks.filter((task) => !task.assigneeMembership && !task.assigneeVolunteer && task.status !== "COMPLETED").length;
  const selectedService = services.find((service) => service.id === serviceId);
  const hasFilters = Boolean(mine || overdue || status !== "ALL" || priority !== "ALL" || serviceId);

  return (
    <>
      <PageHeader
        eyebrow="Production management"
        title="Production"
        description="The work the media team must complete, connected to the service it supports. Status, ownership and due dates are recorded, never inferred."
        actions={
          <>
            <ButtonLink href={mine ? "/production" : "/production?mine=1"} variant="secondary" size="sm">
              {mine ? "Show all tasks" : "Only my tasks"}
            </ButtonLink>
            {can(ctx.membership.role, "task.create") ? (
              <ButtonLink href="/production/new" variant="brass" size="sm">
                <Plus className="h-4 w-4" /> New task
              </ButtonLink>
            ) : null}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Tasks in view" value={tasks.length} hint={selectedService ? selectedService.title : "All services"} />
        <StatTile
          label="Past due"
          value={overdueCount}
          tone={overdueCount > 0 ? "critical" : "default"}
          hint="Open work past its recorded due date"
        />
        <StatTile
          label="Unassigned"
          value={unassigned}
          tone={unassigned > 0 ? "caution" : "default"}
          hint="Open tasks without an accountable person"
        />
        <StatTile
          label="Completed"
          value={tasks.filter((task) => task.status === "COMPLETED").length}
          tone="positive"
          hint="In the current view"
        />
      </div>

      <form method="get" className="card mb-5 grid grid-cols-1 gap-3 p-4 md:grid-cols-2 xl:grid-cols-6 xl:items-end">
        <div className="xl:col-span-2">
          <label htmlFor="serviceId" className="eyebrow mb-1.5 block">
            Service
          </label>
          <select id="serviceId" name="serviceId" defaultValue={serviceId} className="input">
            <option value="">All services</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {formatServiceLabel(service, timeZone)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="status" className="eyebrow mb-1.5 block">
            Status
          </label>
          <select id="status" name="status" defaultValue={status} className="input">
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "Any status" : value === "TODO" ? "To do" : value === "IN_PROGRESS" ? "In progress" : humanize(value)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="priority" className="eyebrow mb-1.5 block">
            Priority
          </label>
          <select id="priority" name="priority" defaultValue={priority} className="input">
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {value === "ALL" ? "Any priority" : humanize(value)}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-sm text-ink">
          <input type="checkbox" name="overdue" value="1" defaultChecked={overdue} className="h-4 w-4 accent-[#B08A4F]" />
          Past due only
        </label>
        <div className="flex gap-2">
          <button type="submit" className="inline-flex h-10 flex-1 items-center justify-center rounded-md bg-forest px-4 text-sm font-medium text-ivory-50 hover:bg-forest-800">
            Apply
          </button>
          {hasFilters ? (
            <Link href="/production" className="inline-flex h-10 items-center justify-center rounded-md border border-line px-3 text-sm text-ink-muted hover:border-brass/70">
              Clear
            </Link>
          ) : null}
        </div>
        {mine ? <input type="hidden" name="mine" value="1" /> : null}
      </form>

      {tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListChecks className="h-5 w-5" />}
            title={hasFilters ? "No tasks match this view" : mine ? "No tasks are assigned to you" : "No production tasks yet"}
            description={
              hasFilters
                ? "Clear or adjust the filters to see the rest of the production work."
                : "Tasks connect service planning to the people and equipment that make it happen."
            }
            action={
              can(ctx.membership.role, "task.create") ? (
                <ButtonLink href="/production/new" variant="brass" size="sm">
                  Create a task
                </ButtonLink>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((column) => {
            const columnTasks = tasks.filter((task) => task.status === column.status);
            return (
              <section key={column.status} className={`card border-t-2 ${column.accent} flex flex-col`} aria-label={column.label}>
                <div className="flex items-center justify-between border-b border-line/70 px-4 py-3">
                  <h2 className="font-display text-base text-forest">{column.label}</h2>
                  <span className="numeric rounded-full bg-ivory-200/70 px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                    {columnTasks.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2 p-3">
                  {columnTasks.length === 0 ? (
                    <p className="px-1 py-6 text-center text-xs text-ink-soft">Nothing here.</p>
                  ) : (
                    columnTasks.map((task) => {
                      const isOverdue =
                        task.dueAt && task.status !== "COMPLETED" && new Date(task.dueAt).getTime() < Date.now();
                      const assignee =
                        task.assigneeVolunteer?.fullName ?? task.assigneeMembership?.user.displayName ?? null;
                      const canComplete =
                        task.status !== "COMPLETED" &&
                        (canManage || (canUpdateOwn && task.assigneeMembershipId === ctx.membership.id));
                      return (
                        <article
                          key={task.id}
                          className="rounded-lg border border-line bg-white p-3 shadow-sm transition-colors hover:border-brass/60"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <StatusPill value={task.priority} />
                            {task.dueAt ? (
                              <span className={`numeric text-[11px] ${isOverdue ? "font-semibold text-critical" : "text-ink-soft"}`}>
                                {isOverdue ? "Due " : ""}
                                {formatDate(task.dueAt, timeZone)}
                              </span>
                            ) : null}
                          </div>
                          <Link
                            href={`/production/${task.id}`}
                            className="mt-2 block text-sm font-medium leading-snug text-ink hover:underline hover:decoration-brass hover:underline-offset-4"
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
                          <p className={`mt-1 flex items-center gap-1 text-xs ${assignee ? "text-ink-soft" : "text-caution"}`}>
                            <UserRound className="h-3 w-3" />
                            {assignee ?? "Unassigned"}
                            {task.department ? ` · ${task.department.name}` : ""}
                          </p>
                          {isOverdue ? (
                            <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-critical">
                              <AlertTriangle className="h-3 w-3" /> Past due
                            </p>
                          ) : null}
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
            {selectedService ? ` · ${selectedService.title}` : ""}
          </span>
          <span>Figures computed from persisted production records.</span>
        </CardBody>
      </Card>
    </>
  );
}
