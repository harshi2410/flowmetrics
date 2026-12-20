import { RolesPermissionsManager } from "@/components/admin/RolesPermissionsManager";
import { SectionTabs, SETTINGS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Roles & Permissions — Flowmetrics",
  description: "Role-Based Access Control matrix, permission grants, and administrative authority.",
};

export default function AdminRolesPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Settings
        </h1>
        <p className="text-sm text-muted">
          Multi-tenant role definitions, permission grants, and access authority boundaries.
        </p>
      </div>

      <SectionTabs tabs={SETTINGS_TABS} label="Settings sections" />

      <RolesPermissionsManager />
    </div>
  );
}
