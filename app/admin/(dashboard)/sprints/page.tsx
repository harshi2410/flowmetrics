import { SprintManagement } from "@/components/admin/SprintManagement";
import { SectionTabs, PROJECTS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sprints (Legacy) — Flowmetrics",
  description: "Legacy sprint records retained for backward compatibility.",
};

export default function AdminSprintsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Projects &amp; Work
        </h1>
        <p className="text-sm text-muted">
          Legacy sprint iteration view preserved while external tracker integrations are planned.
        </p>
      </div>

      <SectionTabs tabs={PROJECTS_TABS} label="Projects and work sections" />

      <div className="rounded-lg border border-line bg-surface-subtle px-4 py-2.5 text-xs text-muted">
        <span className="font-semibold text-text">Deprecated from primary navigation:</span>{" "}
        Flowmetrics does not aim to replace Jira or Linear. Existing sprint records and APIs remain intact here during transition.
      </div>

      <SprintManagement />
    </div>
  );
}
