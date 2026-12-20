"use client";

import { useState, useEffect, useCallback } from "react";
import { getAdminHeaders } from "@/lib/auth-client";
import { getApiBaseUrl } from "@/lib/api-client";
import { usePermissions } from "@/lib/use-permissions";
import { ReadOnlyNotice } from "@/components/ui/PermissionGate";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Modal,
  StatCard,
  TableSkeleton,
  type BadgeTone,
} from "@/components/ui/AdminPrimitives";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icons";

interface RelatedEntity {
  type: string;
  id: string;
  label: string;
}

interface EvidenceRef {
  sourceSystem: string;
  recordId: string | null;
  excerpt: string;
  url?: string | null;
}

interface DriftFinding {
  id: string;
  finding_type: string;
  classification:
    | "confirmed_drift"
    | "potential_drift"
    | "insufficient_evidence"
    | "resolved_drift";
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  explanation: string;
  expected_state: Record<string, unknown>;
  observed_state: Record<string, unknown>;
  related_entities: RelatedEntity[];
  evidence_refs: EvidenceRef[];
  confidence: number;
  status: "open" | "acknowledged" | "investigating" | "resolved" | "dismissed";
  resolution_notes: string | null;
  detected_at: string;
  last_seen_at: string;
}

interface InvestigationBundle {
  preliminaryExplanation: string;
  suggestedNextSteps: string[];
  autonomousExecutionAllowed: boolean;
  generatedAt: string;
  evidenceBundle: {
    contextRecords: Array<Record<string, unknown>>;
    linkedCommitments: Array<Record<string, unknown>>;
    previousDecisions: Array<Record<string, unknown>>;
    projects: Array<Record<string, unknown>>;
    tasks: Array<Record<string, unknown>>;
    operationalSignals: Array<Record<string, unknown>>;
  };
}

const CLASS_LABEL: Record<DriftFinding["classification"], { label: string; tone: BadgeTone }> = {
  confirmed_drift: { label: "Confirmed Drift", tone: "danger" },
  potential_drift: { label: "Potential Drift", tone: "warning" },
  insufficient_evidence: { label: "Insufficient Evidence", tone: "muted" },
  resolved_drift: { label: "Resolved", tone: "success" },
};

const SEVERITY_TONE: Record<DriftFinding["severity"], BadgeTone> = {
  critical: "danger",
  high: "warning",
  medium: "default",
  low: "muted",
};

export function DriftCenter() {
  const perms = usePermissions();
  const canManage = perms.hasPermission("drift.manage");
  const [findings, setFindings] = useState<DriftFinding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [filterClass, setFilterClass] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  const [selected, setSelected] = useState<DriftFinding | null>(null);
  const [investigation, setInvestigation] = useState<InvestigationBundle | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState("");

  const loadFindings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "100", offset: "0" });
      if (filterClass !== "all") params.set("classification", filterClass);
      if (filterStatus !== "all") params.set("status", filterStatus);

      const res = await fetch(`${getApiBaseUrl()}/api/drift/findings?${params.toString()}`, {
        headers: getAdminHeaders(),
        credentials: "include",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.message || `Failed to load drift findings (HTTP ${res.status}).`);
        setFindings([]);
        return;
      }
      const json = await res.json();
      setFindings(Array.isArray(json.data) ? json.data : []);
    } catch {
      setError("Network error while reaching /api/drift/findings.");
      setFindings([]);
    } finally {
      setLoading(false);
    }
  }, [filterClass, filterStatus]);

  useEffect(() => {
    void loadFindings();
  }, [loadFindings]);

  const handleRunScan = async () => {
    setScanning(true);
    setScanMessage(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/drift/detect`, {
        method: "POST",
        headers: getAdminHeaders(),
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setScanMessage({
          text: json.message || `Drift detection failed (HTTP ${res.status}).`,
          type: "error",
        });
        return;
      }
      const d = json.data;
      setScanMessage({
        text: `Scan complete: ${d?.commitmentsEvaluated ?? 0} commitment(s) evaluated, ${d?.created ?? 0} new, ${d?.updated ?? 0} updated, ${d?.autoResolved ?? 0} auto-resolved.`,
        type: "success",
      });
      await loadFindings();
    } catch {
      setScanMessage({
        text: "Network error while executing drift detection.",
        type: "error",
      });
    } finally {
      setScanning(false);
    }
  };

  const openDetail = (finding: DriftFinding) => {
    setSelected(finding);
    setInvestigation(null);
    setResolutionNotes(finding.resolution_notes || "");
  };

  const handleAction = async (action: "acknowledge" | "resolve" | "investigate") => {
    if (!selected) return;
    setActionBusy(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/drift/findings/${selected.id}/${action}`, {
        method: "POST",
        headers: getAdminHeaders(),
        credentials: "include",
        body:
          action === "resolve"
            ? JSON.stringify({ resolutionNotes: resolutionNotes.trim() || undefined })
            : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setScanMessage({
          text: json.message || `Failed to ${action} finding.`,
          type: "error",
        });
        return;
      }
      if (action === "investigate" && json.data) {
        setInvestigation(json.data as InvestigationBundle);
        setSelected((prev) => (prev ? { ...prev, status: "investigating" } : prev));
      } else if (json.data) {
        setSelected(json.data as DriftFinding);
      }
      await loadFindings();
    } catch {
      setScanMessage({ text: `Network error during ${action}.`, type: "error" });
    } finally {
      setActionBusy(false);
    }
  };

  const handleProposeRemediation = async () => {
    if (!selected) return;
    setActionBusy(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/drift/findings/${selected.id}/propose-remediation`, {
        method: "POST",
        headers: getAdminHeaders(),
        credentials: "include",
        body: JSON.stringify({
          actionKind: "create_dependency_task",
          toolName: "create_operations_task",
          proposedAction: `Create remediation task to resolve: ${selected.title}`,
          payload: { title: `Remediate: ${selected.title}`, priority: selected.severity },
          affectedProjectCount: 1,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setScanMessage({
          text: json.message || "Failed to propose remediation.",
          type: "error",
        });
        return;
      }
      setScanMessage({
        text: `Remediation proposed (risk: ${json.data?.risk_level || "medium"}). Review it in Approvals.`,
        type: "success",
      });
    } catch {
      setScanMessage({ text: "Network error proposing remediation.", type: "error" });
    } finally {
      setActionBusy(false);
    }
  };

  const openCount = findings.filter((f) =>
    ["open", "acknowledged", "investigating"].includes(f.status)
  ).length;
  const confirmedCount = findings.filter(
    (f) => f.classification === "confirmed_drift" && f.status !== "resolved"
  ).length;
  const potentialCount = findings.filter(
    (f) => f.classification === "potential_drift" && f.status !== "resolved"
  ).length;
  const insufficientCount = findings.filter(
    (f) => f.classification === "insufficient_evidence" && f.status !== "resolved"
  ).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active findings" value={openCount} hint="Open, acknowledged, or investigating" icon="alert" />
        <StatCard
          label="Confirmed drift"
          value={confirmedCount}
          hint="Verified mismatch vs expected state"
          tone={confirmedCount > 0 ? "danger" : "success"}
          icon="observability"
        />
        <StatCard
          label="Potential drift"
          value={potentialCount}
          hint="Requires human review"
          tone={potentialCount > 0 ? "warning" : "default"}
          icon="clock"
        />
        <StatCard
          label="Insufficient evidence"
          value={insufficientCount}
          hint="Missing linked proof or connector"
          icon="knowledge"
        />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by classification"
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="fm-input"
            >
              <option value="all">All classifications</option>
              <option value="confirmed_drift">Confirmed drift</option>
              <option value="potential_drift">Potential drift</option>
              <option value="insufficient_evidence">Insufficient evidence</option>
              <option value="resolved_drift">Resolved</option>
            </select>

            <select
              aria-label="Filter by status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="fm-input"
            >
              <option value="all">All statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="investigating">Investigating</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={loadFindings}>
              <Icon name="refresh" className="h-3.5 w-3.5" />
              Refresh
            </Button>
            {canManage && (
              <Button variant="primary" size="sm" loading={scanning} onClick={handleRunScan}>
                <Icon name="observability" className="h-3.5 w-3.5" />
                {scanning ? "Scanning…" : "Run Drift Scan"}
              </Button>
            )}
          </div>
        </div>

        {!perms.loading && !canManage && (
          <div className="px-5 pt-4">
            <ReadOnlyNotice roleName={perms.roleName} requiredPermission="drift.manage" />
          </div>
        )}

        {scanMessage && (
          <div
            role={scanMessage.type === "error" ? "alert" : "status"}
            className={`mx-5 mt-4 rounded-lg border px-3 py-2 text-xs font-medium ${
              scanMessage.type === "success"
                ? "border-success/25 bg-success/10 text-success"
                : "border-danger/25 bg-danger/10 text-danger"
            }`}
          >
            {scanMessage.text}
          </div>
        )}

        <div className="p-5">
          {loading ? (
            <TableSkeleton rows={5} />
          ) : error ? (
            <ErrorState title="Drift Center unavailable" description={error} onRetry={loadFindings} />
          ) : findings.length === 0 ? (
            <EmptyState
              icon="check"
              title="No drift findings match current filters"
              description="Confirm commitments in the Context Graph and run a drift scan to compare expected outcomes against tracked execution."
              actionLabel="Run Drift Scan"
              onAction={handleRunScan}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-subtle text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Finding</th>
                    <th className="px-4 py-2.5 font-semibold">Classification</th>
                    <th className="px-4 py-2.5 font-semibold">Severity</th>
                    <th className="px-4 py-2.5 font-semibold">Evidence</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Detected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {findings.map((f) => {
                    const cls = CLASS_LABEL[f.classification] || CLASS_LABEL.potential_drift;
                    return (
                      <tr
                        key={f.id}
                        onClick={() => openDetail(f)}
                        className="cursor-pointer transition-colors hover:bg-surface-subtle"
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-text">{f.title}</div>
                          <div className="mt-0.5 text-[11px] text-muted">
                            {f.related_entities.slice(0, 2).map((e) => e.label).join(" · ") || f.finding_type}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={cls.tone}>{cls.label}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={SEVERITY_TONE[f.severity]} className="capitalize">
                            {f.severity}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-muted">
                          {f.evidence_refs.length} ref{f.evidence_refs.length === 1 ? "" : "s"}
                        </td>
                        <td className="px-4 py-3 capitalize text-muted">{f.status}</td>
                        <td className="px-4 py-3 text-right font-mono text-muted">
                          {new Date(f.detected_at).toLocaleDateString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <Modal
        open={Boolean(selected)}
        title={selected?.title || "Finding details"}
        description={
          selected
            ? `${CLASS_LABEL[selected.classification].label} · Severity: ${selected.severity} · Confidence: ${Math.round(Number(selected.confidence) * 100)}%`
            : undefined
        }
        onClose={() => setSelected(null)}
      >
        {selected && (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto text-xs">
            <p className="leading-relaxed text-text">{selected.explanation}</p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-surface-subtle p-3">
                <div className="font-semibold text-text">Expected state</div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] text-muted">
                  {JSON.stringify(selected.expected_state, null, 2)}
                </pre>
              </div>
              <div className="rounded-lg border border-line bg-surface-subtle p-3">
                <div className="font-semibold text-text">Observed state</div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] text-muted">
                  {JSON.stringify(selected.observed_state, null, 2)}
                </pre>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-text">
                Evidence &amp; sources ({selected.evidence_refs.length})
              </h3>
              {selected.evidence_refs.length === 0 ? (
                <p className="mt-1 text-muted">No linked evidence records yet.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {selected.evidence_refs.map((ev, idx) => (
                    <li key={idx} className="rounded-lg border border-line bg-surface p-2.5">
                      <div className="font-mono text-[10px] font-semibold text-link">
                        {ev.sourceSystem}
                      </div>
                      <p className="mt-0.5 text-muted">{ev.excerpt}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="font-semibold text-text">
                Related entities ({selected.related_entities.length})
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selected.related_entities.map((ent, idx) => (
                  <Badge key={idx} tone="muted">
                    {ent.type}: {ent.label}
                  </Badge>
                ))}
              </div>
            </div>

            {investigation && (
              <div className="space-y-2 rounded-lg border border-line-strong bg-surface-subtle p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-text">Investigation Evidence Bundle</span>
                  <Badge tone="muted">Read-only (no autonomous execution)</Badge>
                </div>
                <p className="text-muted">{investigation.preliminaryExplanation}</p>
                <ul className="list-disc space-y-1 pl-4 text-text">
                  {investigation.suggestedNextSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2 border-t border-line pt-3">
              {canManage ? (
                <>
                  <label htmlFor="resolution-notes" className="font-medium text-text">
                    Resolution notes (required to resolve, min 5 chars)
                  </label>
                  <textarea
                    id="resolution-notes"
                    value={resolutionNotes}
                    onChange={(e) => setResolutionNotes(e.target.value)}
                    placeholder="Document how this discrepancy was addressed…"
                    className="fm-input h-16 w-full resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={actionBusy}
                      onClick={() => handleAction("acknowledge")}
                    >
                      Acknowledge
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={actionBusy}
                      onClick={() => handleAction("investigate")}
                    >
                      Start Investigation
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={actionBusy}
                      onClick={handleProposeRemediation}
                    >
                      Propose Remediation
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={actionBusy}
                      disabled={resolutionNotes.trim().length < 5}
                      onClick={() => handleAction("resolve")}
                    >
                      Resolve Finding
                    </Button>
                  </div>
                </>
              ) : (
                <ReadOnlyNotice roleName={perms.roleName} requiredPermission="drift.manage" />
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
