import { SupportTicketsTable } from "@/components/admin/SupportTicketsTable";
import { SectionTabs, SUPPORT_TABS } from "@/components/ui/SectionTabs";

export default function SupportPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Incidents &amp; Support
        </h1>
        <p className="text-sm text-muted">
          Inbound operational incidents, customer signals, triage notes, and SLA targets.
        </p>
      </div>

      <SectionTabs tabs={SUPPORT_TABS} label="Incidents and support sections" />

      <SupportTicketsTable />
    </div>
  );
}
