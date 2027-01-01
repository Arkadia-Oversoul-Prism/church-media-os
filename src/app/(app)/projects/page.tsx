import type { Metadata } from "next";
import Link from "next/link";
import { Clapperboard } from "lucide-react";
import { requirePageContext } from "@/lib/auth/context";
import { can } from "@/lib/auth/policy";
import { createProjectAction } from "@/app/actions/projects";
import { listProjects } from "@/lib/domain/projects";
import { formatDate } from "@/lib/format";
import { AccessDenied } from "@/components/domain/access-denied";
import { StatusPill } from "@/components/domain/status-pill";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { StatTile } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Projects" };

const STATUSES = ["ALL", "DRAFT", "PLANNED", "IN_PRODUCTION", "IN_REVIEW", "COMPLETE", "CANCELLED"] as const;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requirePageContext();
  if (!can(ctx.membership.role, "project.read")) return <AccessDenied />;

  const params = await searchParams;
  const status = (STATUSES as readonly string[]).includes(params.status ?? "") ? params.status : "ALL";
  const projects = await listProjects(ctx, { status: status as (typeof STATUSES)[number] });
  const timeZone = ctx.institution.timezone;
  const canManage = can(ctx.membership.role, "project.manage");

  const open = projects.filter((project) => project.status !== "COMPLETE" && project.status !== "CANCELLED").length;
  const awaitingBrief = projects.filter((project) => project.briefs.length === 0).length;
  const overdue = projects.filter(
    (project) => project.dueAt && project.dueAt < new Date() && project.status !== "COMPLETE" && project.status !== "CANCELLED",
  ).length;

  return (
    <>
      <PageHeader
        eyebrow="Production projects"
        title="Projects"
        description="A project carries the brief, the deliverables and their acceptance. A deliverable is accepted by someone other than the person who delivered it."
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Projects" value={String(projects.length)} hint="In this institution" />
        <StatTile label="Open" value={String(open)} hint="Not complete or cancelled" />
        <StatTile
          label="No brief yet"
          value={String(awaitingBrief)}
          hint="Nothing to plan against"
          tone={awaitingBrief > 0 ? "caution" : "default"}
        />
        <StatTile label="Past due" value={String(overdue)} hint="Due date has passed" tone={overdue > 0 ? "caution" : "default"} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <Card>
          <CardHeader
            title="Project register"
            description="Filter by status. Every row is a persisted project in this institution."
            action={
              <form className="flex items-center gap-2" action="/projects">
                <Select name="status" defaultValue={status} className="w-40">
                  {STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {value.replaceAll("_", " ")}
                    </option>
                  ))}
                </Select>
                <button className="btn btn-secondary btn-sm" type="submit">
                  Filter
                </button>
              </form>
            }
          />
          <CardBody className="overflow-x-auto p-0">
            {projects.length === 0 ? (
              <div className="p-5">
                <EmptyState title="No project recorded" description="Create a project to plan a production against a brief." />
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-5 py-2.5">Project</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Brief</th>
                    <th className="px-3 py-2.5">Deliverables</th>
                    <th className="px-5 py-2.5">Due</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((project) => (
                    <tr key={project.id} className="border-b border-line/40 last:border-0">
                      <td className="px-5 py-3">
                        <Link href={`/projects/${project.id}`} className="font-medium text-forest hover:underline">
                          {project.code} · {project.title}
                        </Link>
                        <p className="text-xs text-ink-soft">
                          {project.department?.name ?? "Whole institution"}
                          {project.owner ? ` · ${project.owner.user.displayName}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <StatusPill value={project.status} />
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-muted">
                        {project.briefs.length > 0 ? `v${project.briefs[0].version}` : "Not written"}
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-muted">{project._count.deliverables}</td>
                      <td className="px-5 py-3 text-xs text-ink-muted">
                        {project.dueAt ? formatDate(project.dueAt, timeZone) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardBody>
        </Card>

        {canManage ? (
          <Card>
            <CardHeader title="New project" description="A new project starts as a draft and needs a brief before it can be planned." />
            <CardBody>
              <ActionForm action={createProjectAction} submitLabel="Create project" pendingLabel="Creating…" compact>
                <Field label="Code" htmlFor="code" required hint="Short reference, for example EASTER-2027.">
                  <Input id="code" name="code" placeholder="EASTER-2027" required />
                </Field>
                <Field label="Title" htmlFor="title" required>
                  <Input id="title" name="title" placeholder="Easter Sunday broadcast" required />
                </Field>
                <Field label="Summary" htmlFor="summary">
                  <Textarea id="summary" name="summary" placeholder="What this production is for." />
                </Field>
                <Field label="Start date" htmlFor="startsAt">
                  <Input id="startsAt" name="startsAt" type="date" />
                </Field>
                <Field label="Due date" htmlFor="dueAt">
                  <Input id="dueAt" name="dueAt" type="date" />
                </Field>
                <p className="flex items-center gap-2 text-xs text-ink-soft">
                  <Clapperboard className="h-3.5 w-3.5" /> Department scoping follows your membership.
                </p>
              </ActionForm>
            </CardBody>
          </Card>
        ) : null}
      </div>
    </>
  );
}
