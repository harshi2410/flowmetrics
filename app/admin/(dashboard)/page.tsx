import Link from "next/link";
import { query } from "@/lib/db";
import { ErrorState, StatusDot } from "@/components/ui/AdminPrimitives";
import { Button } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

interface OverviewFinding {
  id: string;
  title: string;
  severity: string;
  classification: string;
  status: string;
  detected_at: string;
  explanation: string;
}

interface OverviewCommitment {
  id: string;
  title: string;
  kind: string;
  owner_label: string | null;
  deadline: string | null;
  project_name: string | null;
  project_health: string | null;
}

interface OverviewEvidence {
  id: string;
  source_system: string;
  record_type: string;
  title: string;
  synced_at: string;
}

interface OverviewApproval {
  id: string;
  tool_name: string;
  proposed_action: string;
  risk_level: string;
  created_at: string;
}

interface OverviewRun {
  id: string;
  agent_type: string;
  status: string;
  duration_ms: number;
  created_at: string;
}

interface OverviewData {
  connected: boolean;
  errorMessage?: string;
  findings: OverviewFinding[];
  commitments: OverviewCommitment[];
  evidence: OverviewEvidence[];
  approvals: OverviewApproval[];
  recentRuns: OverviewRun[];
  openTickets: number;
  blockedTasks: number;
  activeProjects: number;
  atRiskProjects: number;
  hasDriftTable: boolean;
}

function relativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "just now";
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function severityDot(sev: string): "danger" | "warning" | "default" | "muted" {
  if (sev === "critical") return "danger";
  if (sev === "high") return "warning";
  if (sev === "medium") return "default";
  return "muted";
}

async function safeCount(sql: string): Promise<number | null> {
  try {
    const res = await query<{ count: string }>(sql);
    return Number(res.rows[0]?.count ?? 0);
  } catch {
    return null;
  }
}

async function fetchOverviewData(): Promise<OverviewData> {
  try {
    await query("SELECT 1");
  } catch (err) {
    return {
      connected: false,
      errorMessage: err instanceof Error ? err.message : "Database unavailable.",
      findings: [],
      commitments: [],
      evidence: [],
      approvals: [],
      recentRuns: [],
      openTickets: 0,
      blockedTasks: 0,
      activeProjects: 0,
      atRiskProjects: 0,
      hasDriftTable: false,
    };
  }

  let hasDriftTable = true;
  const [
    openTickets,
    blockedTasks,
    activeProjects,
    atRiskProjects,
    findingsRes,
    commitmentsRes,
    evidenceRes,
    approvalsRes,
    runsRes,
  ] = await Promise.all([
    safeCount(`SELECT COUNT(*)::text AS count FROM support_tickets WHERE status NOT IN ('resolved', 'closed')`),
    safeCount(`SELECT COUNT(*)::text AS count FROM tasks WHERE status = 'blocked'`),
    safeCount(`SELECT COUNT(*)::text AS count FROM projects WHERE status = 'active'`),
    safeCount(`SELECT COUNT(*)::text AS count FROM projects WHERE status = 'active' AND health IN ('at_risk', 'critical')`),
    query<OverviewFinding>(
      `SELECT id, title, severity, classification, status, explanation, detected_at::text
       FROM drift_findings
       WHERE status IN ('open', 'acknowledged', 'investigating')
       ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, last_seen_at DESC
       LIMIT 6`
    ).catch(() => {
      hasDriftTable = false;
      return { rows: [] as OverviewFinding[] };
    }),
    query<OverviewCommitment>(
      `SELECT c.id, c.title, c.kind, c.owner_label, c.deadline::text,
              p.name AS project_name, p.health AS project_health
       FROM commitments c
       LEFT JOIN projects p ON p.id = c.project_id
       WHERE c.status = 'confirmed'
       ORDER BY c.deadline ASC NULLS LAST
       LIMIT 6`
    ).catch(() => ({ rows: [] as OverviewCommitment[] })),
    query<OverviewEvidence>(
      `SELECT id, source_system, record_type, title, synced_at::text
       FROM context_records
       WHERE status != 'deleted'
       ORDER BY synced_at DESC
       LIMIT 6`
    ).catch(() => ({ rows: [] as OverviewEvidence[] })),
    query<OverviewApproval>(
      `SELECT id, tool_name, proposed_action, risk_level, created_at::text
       FROM agent_approvals
       WHERE status = 'pending'
       ORDER BY created_at DESC
       LIMIT 5`
    ).catch(() => ({ rows: [] as OverviewApproval[] })),
    query<OverviewRun>(
      `SELECT id, agent_type, status, duration_ms, created_at::text
       FROM agent_executions
       ORDER BY created_at DESC
       LIMIT 5`
    ).catch(() => ({ rows: [] as OverviewRun[] })),
  ]);

  return {
    connected: true,
    findings: findingsRes.rows,
    commitments: commitmentsRes.rows,
    evidence: evidenceRes.rows,
    approvals: approvalsRes.rows,
    recentRuns: runsRes.rows,
    openTickets: openTickets ?? 0,
    blockedTasks: blockedTasks ?? 0,
    activeProjects: activeProjects ?? 0,
    atRiskProjects: atRiskProjects ?? 0,
    hasDriftTable,
  };
}

export default async function OverviewPage() {
  const data = await fetchOverviewData();

  const summaryLine = data.connected
    ? `${data.findings.length} open finding${data.findings.length === 1 ? "" : "s"}, ${data.blockedTasks} blocked task${data.blockedTasks === 1 ? "" : "s"}, ${data.atRiskProjects} of ${data.activeProjects} active projects at risk, ${data.approvals.length} pending approval${data.approvals.length === 1 ? "" : "s"}.`
    : "Database connection unavailable.";

  return (
    <div className="space-y-7">
      {/* Header */}
      <header className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            Overview
          </h1>
          <p className="mt-1 text-[13px] text-muted tabular-nums">{summaryLine}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button href="/admin/drift" size="sm" variant="primary">
            Open Drift
          </Button>
          <Button href="/admin/approvals" size="sm" variant="secondary">
            Approvals ({data.approvals.length})
          </Button>
        </div>
      </header>

      {!data.connected ? (
        <ErrorState
          title="Telemetry source unavailable"
          description={`PostgreSQL could not be reached (${data.errorMessage}). No synthetic metrics are displayed.`}
        />
      ) : (
        <div className="space-y-6">
          {/* 1. What needs attention? */}
          <section aria-labelledby="q1-attention" className="rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <h2 id="q1-attention" className="text-[13px] font-semibold text-text">
                  1. What needs attention
                </h2>
                <p className="text-xs text-muted">
                  Open drift findings ordered by severity ({data.openTickets} open ticket{data.openTickets === 1 ? "" : "s"})
                </p>
              </div>
              <Link href="/admin/drift" className="text-xs font-medium text-link hover:underline">
                View all drift
              </Link>
            </div>
            {data.findings.length === 0 ? (
              <p className="px-4 py-6 text-xs text-muted">
                {data.hasDriftTable
                  ? "No open drift findings. Run a drift scan from Drift to evaluate confirmed commitments."
                  : "Drift tables are not migrated yet. Apply migration 011–013 to enable drift findings."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-line bg-surface-subtle text-[11px] font-medium text-muted">
                    <tr>
                      <th className="px-4 py-2">Finding</th>
                      <th className="px-3 py-2">Severity</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-4 py-2 text-right">Detected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.findings.map((f) => (
                      <tr key={f.id} className="hover:bg-surface-subtle/60">
                        <td className="px-4 py-2.5">
                          <Link href="/admin/drift" className="font-medium text-text hover:text-link">
                            {f.title}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5 text-xs capitalize">
                          <StatusDot tone={severityDot(f.severity)} label={f.severity} />
                        </td>
                        <td className="px-3 py-2.5 text-xs capitalize text-muted">{f.status}</td>
                        <td
                          className="px-4 py-2.5 text-right text-xs text-muted tabular-nums"
                          title={f.detected_at}
                        >
                          {relativeTime(f.detected_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 2. Why does it matter? */}
          <section aria-labelledby="q2-why" className="rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <h2 id="q2-why" className="text-[13px] font-semibold text-text">
                  2. Why it matters
                </h2>
                <p className="text-xs text-muted">
                  Confirmed commitments and threatened projects with explicit owners and due dates
                </p>
              </div>
              <Link href="/admin/context" className="text-xs font-medium text-link hover:underline">
                View commitments
              </Link>
            </div>
            {data.commitments.length === 0 ? (
              <p className="px-4 py-6 text-xs text-muted">No confirmed commitments recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-line bg-surface-subtle text-[11px] font-medium text-muted">
                    <tr>
                      <th className="px-4 py-2">Commitment</th>
                      <th className="px-3 py-2">Project</th>
                      <th className="px-3 py-2">Owner</th>
                      <th className="px-4 py-2 text-right">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.commitments.map((c) => (
                      <tr key={c.id} className="hover:bg-surface-subtle/60">
                        <td className="px-4 py-2.5 font-medium text-text">{c.title}</td>
                        <td className="px-3 py-2.5 text-xs text-muted">
                          {c.project_name ? (
                            <span className="inline-flex items-center gap-1.5">
                              <StatusDot
                                tone={
                                  c.project_health === "critical"
                                    ? "danger"
                                    : c.project_health === "at_risk"
                                      ? "warning"
                                      : "success"
                                }
                              />
                              {c.project_name}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted">{c.owner_label || "Unstated"}</td>
                        <td
                          className="px-4 py-2.5 text-right text-xs text-muted tabular-nums"
                          title={c.deadline || undefined}
                        >
                          {c.deadline ? c.deadline.slice(0, 10) : "Unstated"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 3 & 4 side by side */}
          <div className="grid gap-5 lg:grid-cols-2">
            {/* 3. What is the evidence? */}
            <section aria-labelledby="q3-evidence" className="rounded-lg border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <h2 id="q3-evidence" className="text-[13px] font-semibold text-text">
                  3. Supporting evidence
                </h2>
                <Link href="/admin/context" className="text-xs font-medium text-link hover:underline">
                  Context records
                </Link>
              </div>
              {data.evidence.length === 0 ? (
                <p className="px-4 py-6 text-xs text-muted">No synced context records available.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {data.evidence.map((ev) => (
                    <li key={ev.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-text">{ev.title}</div>
                        <div className="font-mono text-[11px] text-muted">
                          {ev.source_system} · {ev.record_type}
                        </div>
                      </div>
                      <span className="shrink-0 text-muted tabular-nums" title={ev.synced_at}>
                        {relativeTime(ev.synced_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 4. What can I do next? */}
            <section aria-labelledby="q4-next" className="rounded-lg border border-line bg-surface">
              <div className="border-b border-line px-4 py-3">
                <h2 id="q4-next" className="text-[13px] font-semibold text-text">
                  4. Next actions
                </h2>
              </div>
              <div className="divide-y divide-line text-[13px]">
                <Link href="/admin/drift" className="flex items-center justify-between px-4 py-3 hover:bg-surface-subtle">
                  <span>Review open drift findings and run detection</span>
                  <span className="text-xs text-link">Drift</span>
                </Link>
                <Link href="/admin/investigations" className="flex items-center justify-between px-4 py-3 hover:bg-surface-subtle">
                  <span>Inspect evidence-backed investigation reports</span>
                  <span className="text-xs text-link">Investigations</span>
                </Link>
                <Link href="/admin/approvals" className="flex items-center justify-between px-4 py-3 hover:bg-surface-subtle">
                  <span>Review {data.approvals.length} pending approval request{data.approvals.length === 1 ? "" : "s"}</span>
                  <span className="text-xs text-link">Approvals</span>
                </Link>
                <Link href="/admin/projects" className="flex items-center justify-between px-4 py-3 hover:bg-surface-subtle">
                  <span>Unblock tasks and update project status</span>
                  <span className="text-xs text-link">Work</span>
                </Link>
              </div>
            </section>
          </div>

          {/* 5. What is the agent doing? */}
          <section aria-labelledby="q5-agent" className="rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 id="q5-agent" className="text-[13px] font-semibold text-text">
                5. Agent activity
              </h2>
              <Link href="/admin/activity" className="text-xs font-medium text-link hover:underline">
                Full timeline
              </Link>
            </div>
            {data.recentRuns.length === 0 && data.approvals.length === 0 ? (
              <p className="px-4 py-6 text-xs text-muted">No agent executions or pending approvals recorded.</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.approvals.map((app) => (
                  <li key={app.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-link">{app.tool_name}</span>
                      <span className="ml-2 text-text">{app.proposed_action}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <StatusDot tone={app.risk_level === "high" || app.risk_level === "critical" ? "danger" : "warning"} label={`awaiting (${app.risk_level})`} />
                      <span className="text-muted tabular-nums" title={app.created_at}>{relativeTime(app.created_at)}</span>
                    </div>
                  </li>
                ))}
                {data.recentRuns.map((run) => (
                  <li key={run.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-text">{run.agent_type}</span>
                      <span className="ml-2 text-muted tabular-nums">{run.duration_ms} ms</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <StatusDot
                        tone={run.status === "completed" ? "success" : run.status === "failed" ? "danger" : "default"}
                        label={run.status.replaceAll("_", " ")}
                      />
                      <span className="text-muted tabular-nums" title={run.created_at}>{relativeTime(run.created_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
