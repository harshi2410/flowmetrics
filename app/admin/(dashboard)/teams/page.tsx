import { TeamManagement } from "@/components/admin/TeamManagement";
import { SectionTabs, PROJECTS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Teams — Flowmetrics",
  description: "Manage cross-functional squads, engineering team leads, and operational ownership.",
};

export default function AdminTeamsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Projects &amp; Work
        </h1>
        <p className="text-sm text-muted">
          Operational teams and designated owners used to route incidents and investigations.
        </p>
      </div>

      <SectionTabs tabs={PROJECTS_TABS} label="Projects and work sections" />

      <TeamManagement />
    </div>
  );
}
