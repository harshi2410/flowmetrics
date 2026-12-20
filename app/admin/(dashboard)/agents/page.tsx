import { AgentOpsDashboard } from "@/components/admin/AgentOpsDashboard";
import { SectionTabs, AI_WORKSPACE_TABS } from "@/components/ui/SectionTabs";

export default function AgentsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          AI Workspace
        </h1>
        <p className="text-sm text-muted">
          Execute controlled agents with verified tool boundaries, shadow mode, and event-driven automation rules.
        </p>
      </div>

      <SectionTabs tabs={AI_WORKSPACE_TABS} label="AI workspace sections" />

      <AgentOpsDashboard />
    </div>
  );
}
