"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface SectionTabItem {
  href: string;
  label: string;
  badge?: string;
}

export function SectionTabs({
  tabs,
  label = "Section navigation",
}: {
  tabs: SectionTabItem[];
  label?: string;
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label={label}
      className="flex items-center gap-1 overflow-x-auto border-b border-line pb-px"
    >
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? "border-link font-semibold text-text"
                : "border-transparent text-muted hover:border-line-strong hover:text-text"
            }`}
          >
            <span>{tab.label}</span>
            {tab.badge && (
              <span className="rounded border border-line bg-surface-subtle px-1.5 py-0.5 text-[10px] font-medium text-muted">
                {tab.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export const CONTEXT_TABS: SectionTabItem[] = [
  { href: "/admin/context", label: "Sources & Commitments" },
  { href: "/admin/knowledge", label: "Knowledge Base" },
];

export const PROJECTS_TABS: SectionTabItem[] = [
  { href: "/admin/projects", label: "Projects" },
  { href: "/admin/tasks", label: "Tasks" },
  { href: "/admin/workload", label: "Workload" },
  { href: "/admin/teams", label: "Teams" },
  { href: "/admin/sprints", label: "Sprints", badge: "Legacy" },
];

export const SUPPORT_TABS: SectionTabItem[] = [
  { href: "/admin/support", label: "Incidents & Tickets" },
  { href: "/admin/support/queues", label: "Queues" },
  { href: "/admin/support/sla", label: "SLA Policies" },
];

export const AI_WORKSPACE_TABS: SectionTabItem[] = [
  { href: "/admin/agents", label: "Control Deck" },
  { href: "/admin/workflows", label: "Automation Rules" },
];

export const ACTIVITY_TABS: SectionTabItem[] = [
  { href: "/admin/activity", label: "Timeline" },
  { href: "/admin/agent-runs", label: "Agent Runs" },
  { href: "/admin/audit", label: "Audit Log" },
  { href: "/admin/observability", label: "Traces" },
  { href: "/admin/evaluations", label: "Evaluations" },
];

// Keep alias so existing imports compile cleanly
export const AGENT_RUNS_TABS = ACTIVITY_TABS;

export const SETTINGS_TABS: SectionTabItem[] = [
  { href: "/admin/settings", label: "Organization" },
  { href: "/admin/members", label: "Members & Roles" },
  { href: "/admin/roles", label: "Permissions" },
  { href: "/admin/support", label: "Operations & Support" },
];
