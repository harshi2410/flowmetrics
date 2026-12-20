"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { getAdminHeaders, getAdminAuthToken } from "@/lib/auth-client";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/AdminPrimitives";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icons";

interface ApprovalItem {
  id: string;
  execution_id: string;
  tool_name: string;
  proposed_action: string;
  payload: Record<string, unknown>;
  risk_level: string;
  status: string;
  created_at: string;
}

interface ToolItem {
  name: string;
  description: string;
  parameters: Record<string, string>;
  riskLevel: string;
  requiresApproval: boolean;
}

interface ExecutionResult {
  id?: string;
  status?: string;
  output?: {
    recommendation?: {
      recommendedPriority?: string;
      category?: string;
      reasoning?: string;
    };
  };
}

export function AgentOpsDashboard() {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);
  const [triggering, setTriggering] = useState(false);
  const [agentType, setAgentType] = useState<"support_triage" | "ops_orchestrator">(
    "support_triage"
  );
  const [shadowMode, setShadowMode] = useState(true);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [lastExecution, setLastExecution] = useState<ExecutionResult | null>(null);

  const loadData = useCallback(async () => {
    const token = getAdminAuthToken();
    if (!token) {
      setError("Sign in with an API session token to access the AI Workspace.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [appRes, toolsRes] = await Promise.all([
        fetch("/api/agents/approvals", { headers: getAdminHeaders() }),
        fetch("/api/agents/tools", { headers: getAdminHeaders() }),
      ]);

      if (!appRes.ok && !toolsRes.ok) {
        setError(`Failed to reach agent APIs (HTTP ${appRes.status}).`);
        return;
      }

      if (appRes.ok) {
        const appJson = await appRes.json();
        setApprovals(Array.isArray(appJson.data) ? appJson.data : []);
      }
      if (toolsRes.ok) {
        const toolsJson = await toolsRes.json();
        setTools(Array.isArray(toolsJson.data) ? toolsJson.data : []);
      }
    } catch {
      setError("Network error connecting to agent control endpoints.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTriggerAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;

    setTriggering(true);
    setActionMessage(null);
    try {
      const res = await fetch("/api/agents/execute", {
        method: "POST",
        headers: getAdminHeaders(),
        body: JSON.stringify({
          agentType,
          input: { subject, description },
          shadowMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLastExecution(data.data || null);
        setActionMessage({
          text: "Agent execution completed.",
          type: "success",
        });
        void loadData();
      } else {
        setActionMessage({
          text:
            data.error?.message ||
            data.message ||
            "Failed to trigger agent execution.",
          type: "error",
        });
      }
    } catch {
      setActionMessage({
        text: "Network error connecting to agent execution engine.",
        type: "error",
      });
    } finally {
      setTriggering(false);
    }
  };

  const handleReviewApproval = async (
    approvalId: string,
    action: "approve" | "reject"
  ) => {
    setActionMessage(null);
    try {
      const res = await fetch(`/api/agents/approvals/${approvalId}/review`, {
        method: "POST",
        headers: getAdminHeaders(),
        body: JSON.stringify({
          action,
          comment: `Operator selected ${action} from AI Workspace.`,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionMessage({
          text: err.message || `Failed to ${action} approval request.`,
          type: "error",
        });
        return;
      }
      setActionMessage({
        text: `Request ${action === "approve" ? "approved" : "rejected"}.`,
        type: "success",
      });
      void loadData();
    } catch {
      setActionMessage({
        text: "Network error while submitting approval decision.",
        type: "error",
      });
    }
  };

  const pendingCount = approvals.filter((a) => a.status === "pending").length;

  return (
    <div className="space-y-6">
      {/* Execution Controller */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-col gap-3 border-b border-line pb-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-text">
              <Icon name="agents" className="h-4 w-4 text-signal" />
              <span>AI Operations Controller</span>
            </h2>
            <p className="text-xs text-muted">
              Dispatch operational agents with verified tool boundaries and human review gates.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShadowMode((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              shadowMode
                ? "border-warning/30 bg-warning/10 text-warning"
                : "border-signal/30 bg-signal text-signal-text"
            }`}
          >
            <Icon name={shadowMode ? "shield" : "runs"} className="h-3.5 w-3.5" />
            {shadowMode ? "Shadow Mode (Read-Only)" : "Live Execution"}
          </button>
        </div>

        <form onSubmit={handleTriggerAgent} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              aria-label="Agent type"
              value={agentType}
              onChange={(e) =>
                setAgentType(
                  e.target.value as "support_triage" | "ops_orchestrator"
                )
              }
              className="fm-input"
            >
              <option value="support_triage">Support Triage &amp; SLA Agent</option>
              <option value="ops_orchestrator">Operations Sprint Orchestrator</option>
            </select>
            <input
              type="text"
              placeholder="Incident subject or operational request…"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="fm-input sm:col-span-2"
              required
            />
          </div>

          <textarea
            placeholder="Symptoms, logs, or operational context…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="fm-input h-20 w-full resize-y"
          />

          {actionMessage && (
            <div
              role={actionMessage.type === "error" ? "alert" : "status"}
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                actionMessage.type === "success"
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-danger/30 bg-danger/10 text-danger"
              }`}
            >
              {actionMessage.text}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[11px] text-muted">
              {shadowMode
                ? "Agent synthesizes recommendations without modifying database records."
                : "High-risk tool calls automatically pause for human approval."}
            </span>
            <Button type="submit" size="sm" loading={triggering}>
              {triggering ? "Executing…" : "Execute agent"}
            </Button>
          </div>
        </form>

        {lastExecution && (
          <div className="space-y-2 rounded-xl border border-line bg-surface-subtle p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-text">
                <Icon name="check" className="h-3.5 w-3.5 text-success" />
                Execution result [{(lastExecution.status || "unknown").toUpperCase()}]
              </span>
              {lastExecution.id && (
                <span className="font-mono text-[10px] text-muted">
                  {lastExecution.id}
                </span>
              )}
            </div>

            {lastExecution.output?.recommendation && (
              <div className="space-y-1 text-xs">
                <div className="text-text">
                  <span className="text-muted">Recommended priority: </span>
                  <span className="font-semibold text-signal">
                    {lastExecution.output.recommendation.recommendedPriority?.toUpperCase()}
                  </span>
                  <span className="mx-1.5 text-muted">&middot;</span>
                  <span className="text-muted">Category: </span>
                  <span className="font-semibold text-text">
                    {lastExecution.output.recommendation.category}
                  </span>
                </div>
                <p className="leading-relaxed text-muted">
                  {lastExecution.output.recommendation.reasoning}
                </p>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Approvals Queue */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
              <Icon name="shield" className="h-4 w-4 text-signal" />
              <span>Human-in-the-Loop Approvals ({pendingCount} pending)</span>
            </h3>
            <p className="text-xs text-muted">
              High-risk operations requiring explicit authorization before execution.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/admin/approvals" className="text-xs font-medium text-link hover:underline">
              Full queue &rarr;
            </Link>
            <Button variant="secondary" size="sm" onClick={loadData}>
              <Icon name="refresh" className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        <div className="p-5">
          {loading ? (
            <LoadingSkeleton rows={3} />
          ) : error ? (
            <ErrorState
              title="Agent workspace unavailable"
              description={error}
              onRetry={loadData}
            />
          ) : approvals.length === 0 ? (
            <EmptyState
              icon="approvals"
              title="No approvals awaiting review"
              description="Autonomous agent actions are within configured guardrails."
            />
          ) : (
            <div className="divide-y divide-line">
              {approvals.map((app) => (
                <div
                  key={app.id}
                  className="flex flex-col justify-between gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-signal">
                        {app.tool_name}
                      </span>
                      <Badge
                        tone={app.risk_level === "critical" ? "danger" : "warning"}
                      >
                        {app.risk_level.toUpperCase()} RISK
                      </Badge>
                      <Badge tone="muted" className="font-mono capitalize">
                        {app.status}
                      </Badge>
                    </div>
                    <p className="text-xs leading-relaxed text-text">
                      {app.proposed_action}
                    </p>
                    <div className="font-mono text-[10px] text-muted">
                      Execution {app.execution_id} &middot;{" "}
                      {new Date(app.created_at).toLocaleString()}
                    </div>
                  </div>

                  {app.status === "pending" ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => handleReviewApproval(app.id, "reject")}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleReviewApproval(app.id, "approve")}
                      >
                        Approve
                      </Button>
                    </div>
                  ) : (
                    <span className="font-mono text-xs uppercase text-muted">
                      {app.status}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Approved Tool Registry */}
      <Card className="space-y-4 p-5">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text">
            Approved Tool Registry ({tools.length})
          </h3>
          <p className="text-xs text-muted">
            Schema-validated operational tools available to workspace agents.
          </p>
        </div>

        {tools.length === 0 && !loading ? (
          <EmptyState
            icon="plug"
            title="No tools reported"
            description="No registered agent tools were returned by /api/agents/tools."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {tools.map((t) => (
              <div
                key={t.name}
                className="space-y-2 rounded-xl border border-line bg-surface-subtle p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs font-semibold text-signal">
                    {t.name}
                  </span>
                  <Badge tone={t.requiresApproval ? "danger" : "success"}>
                    {t.requiresApproval ? "Approval Req." : "Autonomous"}
                  </Badge>
                </div>
                <p className="line-clamp-2 text-xs leading-relaxed text-muted">
                  {t.description}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
