import { WorkloadTracker } from "@/components/admin/WorkloadTracker";
import { SectionTabs, PROJECTS_TABS } from "@/components/ui/SectionTabs";

export default function WorkloadPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Projects &amp; Work
        </h1>
        <p className="text-sm text-muted">
          Capacity allocation signals and overload detection across workspace members.
        </p>
      </div>

      <SectionTabs tabs={PROJECTS_TABS} label="Projects and work sections" />

      <WorkloadTracker />
    </div>
  );
}
