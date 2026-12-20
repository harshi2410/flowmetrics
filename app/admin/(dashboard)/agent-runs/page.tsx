import { AgentRunsViewer } from "@/components/admin/AgentRunsViewer";
import { SectionTabs, AGENT_RUNS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Agent Runs — Flowmetrics",
  description: "Chronological execution logs, observability traces, and evaluation scorecards.",
};

export default function AdminAgentRunsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Agent Runs
        </h1>
        <p className="text-sm text-muted">
          Execution history, step-level traces, tool invocations, and regression benchmarks.
        </p>
      </div>

      <SectionTabs tabs={AGENT_RUNS_TABS} label="Agent run sections" />

      <AgentRunsViewer />
    </div>
  );
}
