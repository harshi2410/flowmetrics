import { KnowledgeBaseManager } from "@/components/admin/KnowledgeBaseManager";
import { SectionTabs, CONTEXT_TABS } from "@/components/ui/SectionTabs";

export default function KnowledgePage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Context
        </h1>
        <p className="text-sm text-muted">
          Organizational documentation, incident runbooks, and semantic RAG retrieval powering evidence-backed investigations.
        </p>
      </div>

      <SectionTabs tabs={CONTEXT_TABS} label="Context sections" />

      <KnowledgeBaseManager />
    </div>
  );
}
