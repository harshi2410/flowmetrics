"use client";

import { useState, useEffect, useCallback } from "react";
import { getAdminHeaders, getAdminAuthToken } from "@/lib/auth-client";
import { usePermissions } from "@/lib/use-permissions";
import { ReadOnlyNotice } from "@/components/ui/PermissionGate";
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
  reviewed_by?: string | null;
  reviewer_comment?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export function ApprovalsInbox() {
  const perms = usePermissions();
  const canApproveStandard = perms.hasPermission("agents.approve.standard");
  const canApproveHigh = perms.hasPermission("agents.approve.high");
  const canDecideItem = (riskLevel: string) =>
    riskLevel === "high" || riskLevel === "critical" ? canApproveHigh : canApproveStandard;

  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "resolved">("pending");

  const loadApprovals = useCallback(async () => {
    const token = getAdminAuthToken();
    if (!token) {
      setError("Sign in with an API session token to view approval requests.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agents/approvals", { headers: getAdminHeaders() });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.message || `Failed to load approvals (HTTP ${res.status}).`);
        return;
      }
      const json = await res.json();
      setApprovals(Array.isArray(json.data) ? json.data : []);
    } catch {
      setError("Network error while reaching /api/agents/approvals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const handleReview = async (id: string, action: "approve" | "reject") => {
    setBusyId(id);
    setActionFeedback(null);
    try {
      const res = await fetch(`/api/agents/approvals/${id}/review`, {
        method: "POST",
        headers: getAdminHeaders(),
        body: JSON.stringify({
          action,
          comment: `Operator marked as ${action} from Approvals Inbox.`,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionFeedback({
          text: body.message || `Failed to ${action} request (HTTP ${res.status}).`,
          type: "error",
        });
        return;
      }
      setActionFeedback({
        text: `Request ${action === "approve" ? "approved and queued for execution" : "rejected (execution blocked)"}.`,
        type: "success",
      });
      await loadApprovals();
    } catch {
      setActionFeedback({
        text: `Network error while submitting ${action} decision.`,
        type: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = approvals.filter((a) => {
    if (filter === "pending") return a.status === "pending";
    if (filter === "resolved") return a.status !== "pending";
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-text">
            Human-in-the-Loop Review Queue
          </h2>
          <p className="text-xs text-muted">
            High-risk autonomous agent and MCP actions requiring explicit authorization before execution.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(["pending", "resolved", "all"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilter(mode)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                filter === mode
                  ? "bg-signal text-signal-text"
                  : "border border-line bg-surface text-muted hover:text-text"
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {!perms.loading && !canApproveStandard && (
        <ReadOnlyNotice
          roleName={perms.roleName}
          requiredPermission="agents.approve.standard"
        />
      )}

      {actionFeedback && (
        <div
          role={actionFeedback.type === "error" ? "alert" : "status"}
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            actionFeedback.type === "success"
              ? "border-success/25 bg-success/10 text-success"
              : "border-danger/25 bg-danger/10 text-danger"
          }`}
        >
          {actionFeedback.text}
        </div>
      )}

      {loading ? (
        <Card className="p-6">
          <LoadingSkeleton rows={4} />
        </Card>
      ) : error ? (
        <ErrorState
          title="Approvals queue unavailable"
          description={error}
          onRetry={loadApprovals}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="approvals"
          title="No approval requests"
          description={`No approval requests match filter "${filter}". All operations are within guardrails.`}
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const tone =
              item.risk_level === "critical"
                ? "danger"
                : item.risk_level === "high"
                  ? "warning"
                  : "default";

            return (
              <Card key={item.id} className="space-y-4 p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={tone} className="uppercase">
                        {item.risk_level} risk
                      </Badge>
                      <span className="font-mono text-xs font-semibold text-link">
                        {item.tool_name}
                      </span>
                      <Badge
                        tone={
                          item.status === "approved"
                            ? "success"
                            : item.status === "rejected"
                              ? "danger"
                              : "warning"
                        }
                        className="capitalize"
                      >
                        {item.status}
                      </Badge>
                    </div>
                    <p className="text-sm text-text">{item.proposed_action}</p>
                    <p className="font-mono text-[11px] text-muted">
                      Execution {item.execution_id} &middot;{" "}
                      {new Date(item.created_at).toLocaleString()}
                    </p>
                  </div>

                  {item.status === "pending" && canDecideItem(item.risk_level) && (
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => handleReview(item.id, "reject")}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busyId === item.id}
                        onClick={() => handleReview(item.id, "approve")}
                      >
                        <Icon name="check" className="h-3.5 w-3.5" />
                        Approve &amp; Execute
                      </Button>
                    </div>
                  )}
                  {item.status === "pending" && !canDecideItem(item.risk_level) && (
                    <span className="rounded border border-line bg-surface-subtle px-2 py-1 text-[11px] text-muted">
                      {item.risk_level === "high" || item.risk_level === "critical"
                        ? "Owner approval required"
                        : "Approval restricted"}
                    </span>
                  )}
                </div>

                {item.reviewer_comment && (
                  <div className="rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-muted">
                    <span className="font-semibold text-text">Review note:</span>{" "}
                    {item.reviewer_comment}
                    {item.reviewed_at && (
                      <span className="ml-2 font-mono text-[10px]">
                        ({new Date(item.reviewed_at).toLocaleString()})
                      </span>
                    )}
                  </div>
                )}

                <details className="rounded-lg border border-line bg-surface-subtle p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-text">
                    Inspect proposed payload
                  </summary>
                  <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-muted">
                    {JSON.stringify(item.payload, null, 2)}
                  </pre>
                </details>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
