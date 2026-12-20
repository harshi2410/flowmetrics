import { EvaluationsDeck } from "@/components/admin/EvaluationsDeck";
import { SectionTabs, AGENT_RUNS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Evaluations — Flowmetrics",
  description: "Agent benchmark evaluations, accuracy scores, and regression test suites.",
};

export default function AdminEvaluationsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Agent Runs
        </h1>
        <p className="text-sm text-muted">
          Agent regression evaluations, alignment scores, and benchmark execution metrics.
        </p>
      </div>

      <SectionTabs tabs={AGENT_RUNS_TABS} label="Agent run sections" />

      <EvaluationsDeck />
    </div>
  );
}
