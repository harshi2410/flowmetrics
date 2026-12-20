import { SlaManagement } from "@/components/admin/SlaManagement";
import { SectionTabs, SUPPORT_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "SLA Policies — Flowmetrics",
  description: "Configure incident response and resolution time targets by priority.",
};

export default function AdminSlaPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Incidents &amp; Support
        </h1>
        <p className="text-sm text-muted">
          Response and resolution targets that establish expected state for SLA risk flags.
        </p>
      </div>

      <SectionTabs tabs={SUPPORT_TABS} label="Incidents and support sections" />

      <SlaManagement />
    </div>
  );
}
