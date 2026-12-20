import { MemberManagement } from "@/components/admin/MemberManagement";
import { SectionTabs, SETTINGS_TABS } from "@/components/ui/SectionTabs";

export const dynamic = "force-dynamic";

export default function AdminMembersPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Settings
        </h1>
        <p className="text-sm text-muted">
          Manage organization members, invitations, and role assignments.
        </p>
      </div>

      <SectionTabs tabs={SETTINGS_TABS} label="Settings sections" />

      <MemberManagement />
    </div>
  );
}
