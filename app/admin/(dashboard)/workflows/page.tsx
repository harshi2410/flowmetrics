import { WorkflowAutomationManager } from "@/components/admin/WorkflowAutomationManager";
import { SectionTabs, AI_WORKSPACE_TABS } from "@/components/ui/SectionTabs";

export default function WorkflowsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          AI Workspace
        </h1>
        <p className="text-sm text-muted">
          Event triggers and conditional automation rules that dispatch governed operational agents.
        </p>
      </div>

      <SectionTabs tabs={AI_WORKSPACE_TABS} label="AI workspace sections" />

      <WorkflowAutomationManager />
    </div>
  );
}
