import { ContextGraphManager } from "@/components/admin/ContextGraphManager";
import { SectionTabs, CONTEXT_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Context Graph — Flowmetrics",
  description: "Unified context sources, normalized records, commitment extraction, and provenance.",
};

export default function ContextGraphPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Context
        </h1>
        <p className="text-sm text-muted">
          Connect operational sources, extract commitments and decisions, and review provenance before drift evaluation.
        </p>
      </div>

      <SectionTabs tabs={CONTEXT_TABS} label="Context sections" />

      <ContextGraphManager />
    </div>
  );
}
