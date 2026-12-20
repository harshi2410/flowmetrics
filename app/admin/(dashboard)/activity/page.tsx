import { AgentRunsViewer } from "@/components/admin/AgentRunsViewer";
import { AuditLogsViewer } from "@/components/admin/AuditLogsViewer";
import { SectionTabs, ACTIVITY_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Activity — Flowmetrics",
  description: "Unified timeline of agent executions, traces, and audit events.",
};

export default function ActivityPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold tracking-tight text-text">
          Activity
        </h1>
        <p className="mt-1 text-[13px] text-muted">
          Chronological agent executions, tool calls, decisions, and authorization events.
        </p>
      </div>

      <SectionTabs tabs={ACTIVITY_TABS} label="Activity sections" />

      <div className="space-y-6">
        <AgentRunsViewer />
        <AuditLogsViewer />
      </div>
    </div>
  );
}
