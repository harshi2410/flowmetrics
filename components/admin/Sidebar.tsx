"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/lib/auth";
import { getAdminAuthToken } from "@/lib/auth-client";
import { getApiBaseUrl } from "@/lib/api-client";
import { usePermissions } from "@/lib/use-permissions";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { Icon, type IconName } from "@/components/ui/Icons";

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  activePrefixes?: string[];
  requiredPermission?: string;
}

export interface SidebarUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

const primaryNav: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "overview", exact: true },
  {
    href: "/admin/projects",
    label: "Work",
    icon: "projects",
    activePrefixes: ["/admin/projects", "/admin/tasks", "/admin/workload", "/admin/teams", "/admin/sprints"],
  },
  {
    href: "/admin/context",
    label: "Context",
    icon: "knowledge",
    activePrefixes: ["/admin/context", "/admin/knowledge"],
  },
  {
    href: "/admin/drift",
    label: "Drift",
    icon: "observability",
    requiredPermission: "drift.manage",
  },
  {
    href: "/admin/investigations",
    label: "Investigations",
    icon: "search",
    requiredPermission: "investigations.manage",
  },
  {
    href: "/admin/approvals",
    label: "Approvals",
    icon: "approvals",
    requiredPermission: "agents.approve.standard",
  },
  {
    href: "/admin/activity",
    label: "Activity",
    icon: "runs",
    activePrefixes: ["/admin/activity", "/admin/agent-runs", "/admin/audit", "/admin/observability", "/admin/evaluations"],
  },
  {
    href: "/admin/settings",
    label: "Settings",
    icon: "settings",
    requiredPermission: "organization.manage",
    activePrefixes: ["/admin/settings", "/admin/organization", "/admin/members", "/admin/roles", "/admin/support", "/admin/agents", "/admin/workflows"],
  },
];

const ownerWebsiteNav: NavItem[] = [
  { href: "/admin/blog", label: "Blog", icon: "blog" },
  { href: "/admin/pricing", label: "Pricing", icon: "pricing" },
  { href: "/admin/generator", label: "Content Studio", icon: "blog" },
];

interface WorkspaceIdentity {
  orgName: string | null;
  orgRole: string | null;
}

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  if (item.activePrefixes?.length) {
    return item.activePrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function Sidebar({ initialUser }: { initialUser?: SidebarUser | null }) {
  const pathname = usePathname();
  const perms = usePermissions();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [identity, setIdentity] = useState<WorkspaceIdentity>({ orgName: null, orgRole: null });

  useEffect(() => {
    try {
      if (localStorage.getItem("flowmetrics_sidebar_collapsed") === "true") setCollapsed(true);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadIdentity() {
      const token = getAdminAuthToken();
      try {
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`${getApiBaseUrl()}/api/organizations`, {
          headers,
          credentials: "include",
        });
        if (!res.ok) return;
        const json = await res.json();
        const first = Array.isArray(json.data) ? json.data[0] : null;
        if (!cancelled && first?.name) {
          const nextOrg = {
            id: first.id,
            name: String(first.name),
            slug: first.slug,
            role: first.user_role || first.membership?.roleName || null,
          };
          setIdentity({ orgName: nextOrg.name, orgRole: nextOrg.role });
          try {
            localStorage.setItem("flowmetrics_current_org", JSON.stringify(nextOrg));
          } catch {
            // ignore
          }
        }
      } catch {
        // leave null
      }
    }
    void loadIdentity();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("flowmetrics_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const userInitial = (initialUser?.name || initialUser?.email || "U").trim().charAt(0).toUpperCase();
  const showWebsite = !perms.loading && !perms.error && perms.hasPermission("website.manage");

  const visiblePrimary = primaryNav.filter((item) => {
    if (!item.requiredPermission) return true;
    // Fail-open ONLY during initial load or disconnected token check so single-admin cookie sessions stay usable
    if (perms.loading || perms.error) return true;
    return perms.hasPermission(item.requiredPermission);
  });

  return (
    <>
      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between border-b border-sidebar-border bg-sidebar-bg px-4 md:hidden">
        <Link href="/admin" className="flex items-center gap-2 text-sm font-semibold text-sidebar-text">
          <span className="logo-mark" aria-hidden="true" />
          <span>Flowmetrics</span>
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle tone="sidebar" />
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-surface text-sidebar-text"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
          >
            <Icon name={mobileOpen ? "close" : "menu"} className="h-4 w-4" />
          </button>
        </div>
      </header>

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-plum-deep/60 md:hidden"
          aria-hidden="true"
        />
      )}

      {/* Compact Solid Deep Plum Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-sidebar-border bg-sidebar-bg text-sidebar-text transition-all duration-150 md:sticky md:top-0 md:h-screen md:translate-x-0 ${
          collapsed ? "w-[236px] md:w-[68px]" : "w-[236px]"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}
      >
        <div className="flex h-full flex-col">
          {/* Header */}
          <div className={`border-b border-sidebar-border p-3 ${collapsed ? "md:px-2" : ""}`}>
            <div className="flex items-center justify-between gap-2">
              <Link
                href="/admin"
                className={`flex min-w-0 items-center gap-2 text-sm font-semibold tracking-tight text-sidebar-text ${
                  collapsed ? "md:mx-auto" : ""
                }`}
              >
                <span className="logo-mark" aria-hidden="true" />
                <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>Flowmetrics</span>
              </Link>
              <div className={`flex items-center gap-1 ${collapsed ? "md:hidden" : ""}`}>
                <div className="hidden md:block">
                  <ThemeToggle tone="sidebar" />
                </div>
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  className="hidden h-7 w-7 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-surface text-sidebar-muted hover:text-sidebar-text md:inline-flex cursor-pointer"
                  aria-label="Collapse sidebar"
                >
                  <Icon name="collapse" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {collapsed && (
              <div className="mt-2 hidden flex-col items-center gap-1 md:flex">
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-surface text-sidebar-muted hover:text-sidebar-text cursor-pointer"
                  aria-label="Expand sidebar"
                >
                  <Icon name="expand" className="h-3.5 w-3.5" />
                </button>
                <ThemeToggle tone="sidebar" />
              </div>
            )}

            {!collapsed && (
              <div className="mt-3 flex items-center gap-2 rounded-md border border-sidebar-border bg-sidebar-surface px-2.5 py-2">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-purple text-xs font-semibold text-sidebar-text">
                  {userInitial}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-sidebar-text">
                    {identity.orgName || initialUser?.name || "Workspace"}
                  </div>
                  <div className="truncate text-[11px] text-sidebar-muted">
                    {perms.roleName || identity.orgRole || initialUser?.role || "Session"}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Primary Single-Level Navigation */}
          <nav className={`flex-1 space-y-0.5 overflow-y-auto px-2 py-3 ${collapsed ? "md:px-1.5" : ""}`}>
            {visiblePrimary.map((item) => {
              const active = isNavItemActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? item.label : undefined}
                  className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors ${
                    collapsed ? "md:justify-center md:px-0" : ""
                  } ${
                    active
                      ? "bg-sidebar-active font-medium text-sidebar-text"
                      : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-text"
                  }`}
                >
                  <Icon
                    name={item.icon}
                    className={`h-4 w-4 shrink-0 ${active ? "text-sidebar-accent" : "text-sidebar-muted"}`}
                  />
                  <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>{item.label}</span>
                </Link>
              );
            })}

            {/* Owner-only Website CMS section */}
            {showWebsite && (
              <div className="pt-4">
                <div className={`px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-sidebar-muted/80 ${collapsed ? "md:hidden" : ""}`}>
                  Website
                </div>
                {ownerWebsiteNav.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex h-8 items-center gap-2.5 rounded-md px-2.5 text-xs transition-colors ${
                        collapsed ? "md:justify-center md:px-0" : ""
                      } ${
                        active
                          ? "bg-sidebar-active font-medium text-sidebar-text"
                          : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-text"
                      }`}
                    >
                      <Icon name={item.icon} className="h-3.5 w-3.5 shrink-0" />
                      <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </nav>

          {/* Footer */}
          <div className="border-t border-sidebar-border p-2 space-y-0.5">
            <Link
              href="/"
              className={`flex h-8 items-center gap-2.5 rounded-md px-2.5 text-xs text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-text ${
                collapsed ? "md:justify-center md:px-0" : ""
              }`}
            >
              <Icon name="external" className="h-3.5 w-3.5 shrink-0" />
              <span className={collapsed ? "md:hidden" : ""}>Website</span>
            </Link>
            <form
              action={logout}
              onSubmit={() => {
                try {
                  localStorage.removeItem("flowmetrics_token");
                  localStorage.removeItem("flowmetrics_admin_token");
                  localStorage.removeItem("flowmetrics_current_org");
                  localStorage.removeItem("flowmetrics_admin_email");
                } catch {
                  // ignore
                }
              }}
            >
              <button
                type="submit"
                className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-xs text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-accent cursor-pointer ${
                  collapsed ? "md:justify-center md:px-0" : ""
                }`}
              >
                <Icon name="logout" className="h-3.5 w-3.5 shrink-0" />
                <span className={collapsed ? "md:hidden" : ""}>Sign out</span>
              </button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}
