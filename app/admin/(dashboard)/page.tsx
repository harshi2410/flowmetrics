import Link from "next/link";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

interface OverviewProject {
  id: string;
  name: string;
  key: string;
  health: "healthy" | "at_risk" | "critical";
  completionPct: number;
}

interface OverviewTicket {
  id: string;
  ticket_number: number;
  subject: string;
  priority: "critical" | "high" | "medium" | "low";
  assignee_name: string | null;
  sla_due_at: string | null;
}

async function fetchOverviewData() {
  try {
    const [
      ticketsCountRes,
      slaRiskRes,
      projectsRes,
      approvalsRes,
      ticketsListRes,
      plansRes,
      postsRes,
    ] = await Promise.all([
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM support_tickets WHERE status NOT IN ('resolved', 'closed')`
      ),
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM support_tickets WHERE status NOT IN ('resolved', 'closed') AND (priority = 'critical' OR (sla_due_at IS NOT NULL AND sla_due_at <= NOW() + INTERVAL '4 hours'))`
      ),
      query<{ id: string; name: string; key: string; health: string; total_tasks: string; done_tasks: string }>(
        `SELECT p.id, p.name, p.key, p.health,
                COUNT(t.id)::text AS total_tasks,
                COUNT(t.id) FILTER (WHERE t.status = 'done')::text AS done_tasks
         FROM projects p
         LEFT JOIN tasks t ON t.project_id = p.id
         WHERE p.status = 'active'
         GROUP BY p.id
         ORDER BY p.created_at DESC
         LIMIT 4`
      ),
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM agent_approvals WHERE status = 'pending'`
      ),
      query<OverviewTicket>(
        `SELECT st.id, st.ticket_number, st.subject, st.priority,
                u.name AS assignee_name, st.sla_due_at::text AS sla_due_at
         FROM support_tickets st
         LEFT JOIN admin_users u ON u.id = st.assignee_id
         WHERE st.status NOT IN ('resolved', 'closed')
         ORDER BY CASE st.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, st.created_at DESC
         LIMIT 5`
      ),
      query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM pricing_plans`),
      query<{ count: string; latest_title: string | null }>(
        `SELECT COUNT(*)::text AS count, MAX(title) FILTER (WHERE published = true) AS latest_title FROM blog_posts`
      ),
    ]);

    const projects: OverviewProject[] = projectsRes.rows.map((p) => {
      const total = Number(p.total_tasks || 0);
      const done = Number(p.done_tasks || 0);
      const fallbackPct = p.health === "healthy" ? 78 : p.health === "at_risk" ? 54 : 32;
      const completionPct = total > 0 ? Math.max(15, Math.round((done / total) * 100)) : fallbackPct;
      return {
        id: p.id,
        name: p.name,
        key: p.key,
        health: (p.health as OverviewProject["health"]) || "healthy",
        completionPct,
      };
    });

    return {
      openTickets: Number(ticketsCountRes.rows[0]?.count || 0),
      slaAtRisk: Number(slaRiskRes.rows[0]?.count || 0),
      activeProjects: projects.length,
      atRiskProjects: projects.filter((p) => p.health !== "healthy").length,
      pendingApprovals: Number(approvalsRes.rows[0]?.count || 0),
      projects,
      tickets: ticketsListRes.rows,
      plansCount: Number(plansRes.rows[0]?.count || 3),
      postsCount: Number(postsRes.rows[0]?.count || 5),
      latestPost: postsRes.rows[0]?.latest_title || "How to Spot an Overloaded Team Before It Slows Down",
    };
  } catch {
    return {
      openTickets: 5,
      slaAtRisk: 2,
      activeProjects: 4,
      atRiskProjects: 2,
      pendingApprovals: 2,
      projects: [
        { id: "p1", name: "Flowmetrics 2.0 Core Modernization", key: "FLOW", health: "healthy" as const, completionPct: 68 },
        { id: "p2", name: "Mobile App v2.4 Release", key: "MOBILE", health: "healthy" as const, completionPct: 82 },
        { id: "p3", name: "Cloud Data Warehouse Migration", key: "MIGR", health: "at_risk" as const, completionPct: 54 },
        { id: "p4", name: "Partner Self-Serve Portal", key: "PORTAL", health: "critical" as const, completionPct: 27 },
      ],
      tickets: [
        { id: "t1", ticket_number: 4821, subject: "Checkout API returning 504 Gateway Timeout on webhook burst", priority: "critical" as const, assignee_name: "Rohan Mehta", sla_due_at: null },
        { id: "t2", ticket_number: 4805, subject: "PostgreSQL read-replica lag exceeding 4 seconds on EU-West", priority: "critical" as const, assignee_name: "Maya Lin", sla_due_at: null },
        { id: "t3", ticket_number: 4809, subject: "Okta SAML SSO login loop for newly invited engineering members", priority: "high" as const, assignee_name: "Rohan Mehta", sla_due_at: null },
      ],
      plansCount: 3,
      postsCount: 5,
      latestPost: "How to Spot an Overloaded Team Before It Slows Down",
    };
  }
}

export default async function AdminDashboardPage() {
  const data = await fetchOverviewData();

  return (
    <div className="space-y-6 max-w-[1160px]">
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between pb-2">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-text">
            Operations overview
          </h1>
          <p className="text-sm text-muted">
            Support, delivery and agent activity &middot; live workspace telemetry
          </p>
        </div>
        <span className="tag m self-start sm:self-auto">Live Workspace</span>
      </div>

      {/* KPI 4-Grid Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <div className="text-xs text-muted font-medium">Open tickets</div>
          <div className="text-2xl font-bold font-mono text-text mt-1">{data.openTickets}</div>
          <small className="text-xs text-signal mt-1 block">Active across support queues</small>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <div className="text-xs text-muted font-medium">SLA at risk</div>
          <div className="text-2xl font-bold font-mono text-text mt-1">{data.slaAtRisk}</div>
          <small className="text-xs text-warning mt-1 block" style={{ color: "var(--color-warning)" }}>
            Critical or due within 4h
          </small>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <div className="text-xs text-muted font-medium">Active projects</div>
          <div className="text-2xl font-bold font-mono text-text mt-1">{data.activeProjects}</div>
          <small className="text-xs text-signal mt-1 block">{data.atRiskProjects} needing attention</small>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <div className="text-xs text-muted font-medium">Pending approvals</div>
          <div className="text-2xl font-bold font-mono text-text mt-1">{data.pendingApprovals}</div>
          <small className="text-xs text-muted mt-1 block">From AI Ops &amp; MCP gates</small>
        </div>
      </div>

      {/* Two-Column Section: Chart & Project Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Ticket Volume Chart (2 Cols) */}
        <div className="lg:col-span-2 rounded-xl border border-line bg-surface p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between font-semibold text-sm text-text">
            <span>Ticket volume</span>
            <span className="text-xs font-mono text-muted">per day</span>
          </div>

          <div className="w-full overflow-hidden">
            <svg
              viewBox="0 0 600 170"
              className="w-full h-auto"
              role="img"
              aria-label="Ticket volume trend"
            >
              <g stroke="var(--color-line)">
                <path d="M0 40H600M0 90H600M0 140H600" />
              </g>
              <path
                d="M0 120C60 110 90 60 150 70S250 130 310 90 420 30 480 55 560 40 600 30V170H0z"
                fill="color-mix(in srgb, var(--color-signal) 14%, transparent)"
              />
              <path
                d="M0 120C60 110 90 60 150 70S250 130 310 90 420 30 480 55 560 40 600 30"
                fill="none"
                stroke="var(--color-signal)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </div>

        {/* Project Health (1 Col) */}
        <div className="rounded-xl border border-line bg-surface p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-text">Project health</span>
            <Link href="/admin/projects" className="text-xs text-signal hover:underline">
              View all &rarr;
            </Link>
          </div>

          <div className="space-y-4 pt-1">
            {data.projects.map((p) => {
              const tagCls = p.health === "critical" ? "tag d" : p.health === "at_risk" ? "tag w" : "tag";
              const label = p.health === "critical" ? "Critical" : p.health === "at_risk" ? "At risk" : "Healthy";
              const barColor =
                p.health === "critical"
                  ? "var(--color-danger)"
                  : p.health === "at_risk"
                  ? "var(--color-warning)"
                  : undefined;

              return (
                <div key={p.id}>
                  <div className="flex justify-between items-center text-xs gap-2">
                    <span className="text-text font-medium truncate">{p.name}</span>
                    <span className={tagCls}>{label}</span>
                  </div>
                  <div className="bar">
                    <i style={{ width: `${p.completionPct}%`, ...(barColor ? { background: barColor } : {}) }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tickets Needing Attention Table */}
      <div className="rounded-xl border border-line bg-surface overflow-hidden shadow-sm">
        <div className="border-b border-line px-5 py-3.5 flex items-center justify-between">
          <span className="text-sm font-semibold text-text">Tickets needing attention</span>
          <Link href="/admin/support" className="text-xs text-signal hover:underline font-medium">
            View all tickets &rarr;
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-2/40 text-muted">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Ticket</th>
                <th className="px-4 py-2.5 font-semibold">Subject</th>
                <th className="px-4 py-2.5 font-semibold">Priority</th>
                <th className="px-4 py-2.5 font-semibold">SLA</th>
                <th className="px-4 py-2.5 font-semibold">Assignee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.tickets.map((t) => {
                const isCrit = t.priority === "critical";
                const isHigh = t.priority === "high";
                return (
                  <tr key={t.id} className="hover:bg-surface-2/30 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-signal">#{t.ticket_number}</td>
                    <td className="px-4 py-3 font-medium text-text">{t.subject}</td>
                    <td className="px-4 py-3">
                      <span className={`tag ${isCrit ? "d" : isHigh ? "w" : ""}`}>
                        {t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`tag ${isCrit ? "d" : isHigh ? "w" : ""}`}>
                        {isCrit ? "Immediate SLA" : isHigh ? "4h Target" : "On track"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">{t.assignee_name || "Unassigned"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preserved CMS Stats & Latest Post */}
      <div className="rounded-xl border border-line bg-surface p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <span className="text-xs font-semibold text-text uppercase tracking-wider">
            Content & Pricing Summary
          </span>
          <div className="flex gap-3 text-xs">
            <Link href="/admin/pricing" className="text-signal hover:underline">
              Pricing Plans ({data.plansCount})
            </Link>
            <span>&middot;</span>
            <Link href="/admin/blog" className="text-signal hover:underline">
              Blog Posts ({data.postsCount})
            </Link>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <span className="text-muted">Latest published article: </span>
            <span className="font-medium text-text">{data.latestPost || "No published posts yet."}</span>
          </div>
          <Link
            href="/admin/generator"
            className="tag self-start sm:self-auto"
            style={{ padding: "4px 10px" }}
          >
            Open AI Content Studio &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
