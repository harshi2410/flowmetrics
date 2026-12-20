import { QueueManagement } from "@/components/admin/QueueManagement";
import { SectionTabs, SUPPORT_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Support Queues — Flowmetrics",
  description: "Configure inbound support queues, triage routing pipelines, and team assignment.",
};

export default function AdminSupportQueuesPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Incidents &amp; Support
        </h1>
        <p className="text-sm text-muted">
          Routing queues connecting inbound tickets to responsible operational teams.
        </p>
      </div>

      <SectionTabs tabs={SUPPORT_TABS} label="Incidents and support sections" />

      <QueueManagement />
    </div>
  );
}
