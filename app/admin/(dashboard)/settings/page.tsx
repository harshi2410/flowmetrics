import { OrganizationSettings } from "@/components/admin/OrganizationSettings";
import { AccountPasswordCard } from "@/components/admin/AccountPasswordCard";
import { SectionTabs, SETTINGS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Settings — Flowmetrics",
  description: "Configure workspace identity, appearance, members, and access roles.",
};

export default function AdminSettingsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Settings
        </h1>
        <p className="text-sm text-muted">
          Workspace identity, regional defaults, theme preferences, members, and role-based access control.
        </p>
      </div>

      <SectionTabs tabs={SETTINGS_TABS} label="Settings sections" />

      <AccountPasswordCard />

      <OrganizationSettings />
    </div>
  );
}
