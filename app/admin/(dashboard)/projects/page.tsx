import { ProjectManagement } from "@/components/admin/ProjectManagement";
import { SectionTabs, PROJECTS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Projects & Work — Flowmetrics",
  description: "Operational projects, execution context, workload signals, and team ownership.",
};

export default function AdminProjectsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Projects &amp; Work
        </h1>
        <p className="text-sm text-muted">
          Lightweight operational anchors linking initiatives, tracked work, capacity signals, and ownership.
        </p>
      </div>

      <SectionTabs tabs={PROJECTS_TABS} label="Projects and work sections" />

      <ProjectManagement />
    </div>
  );
}
