import { ObservabilityViewer } from "@/components/admin/ObservabilityViewer";
import { SectionTabs, AGENT_RUNS_TABS } from "@/components/ui/SectionTabs";

export default function ObservabilityPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Agent Runs
        </h1>
        <p className="text-sm text-muted">
          Detailed execution tracing, state transitions, tool call telemetry, and evaluation scorecards.
        </p>
      </div>

      <SectionTabs tabs={AGENT_RUNS_TABS} label="Agent run sections" />

      <ObservabilityViewer />
    </div>
  );
}
