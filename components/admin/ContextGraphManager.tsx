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
  LoadingSkeleton,
} from "@/components/ui/AdminPrimitives";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icons";

interface ContextSource {
  id: string;
  source_type: string;
  name: string;
  external_ref: string | null;
  status: "connected" | "disconnected" | "syncing" | "error" | "revoked";
  last_synced_at: string | null;
  last_error: string | null;
  configured?: boolean;
  configuration_note?: string | null;
}

interface Commitment {
  id: string;
  kind: "commitment" | "decision" | "requirement";
  title: string;
  expected_outcome: string;
  owner_label: string | null;
  deadline: string | null;
  confidence: number;
  ambiguity_notes: string | null;
  evidence_excerpt: string | null;
  source_reference: string | null;
  status: "pending_review" | "confirmed" | "rejected" | "fulfilled" | "superseded";
}

export function ContextGraphManager() {
  const perms = usePermissions();
  const canManage = perms.hasPermission("context.manage");
  const [sources, setSources] = useState<ContextSource[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Source registration
  const [sourceType, setSourceType] = useState("internal_operations");
  const [sourceName, setSourceName] = useState("Workspace Operations");
  const [externalRef, setExternalRef] = useState("");
  const [registering, setRegistering] = useState(false);

  // Commitment extraction
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [extracting, setExtracting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const base = getApiBaseUrl();
      const [srcRes, comRes] = await Promise.all([
        fetch(`${base}/api/context/sources`, { headers: getAdminHeaders(), credentials: "include" }),
        fetch(`${base}/api/context/commitments?limit=50`, { headers: getAdminHeaders(), credentials: "include" }),
      ]);
      if (!srcRes.ok || !comRes.ok) {
        setError(`Failed to load context graph (HTTP ${srcRes.ok ? comRes.status : srcRes.status}).`);
        return;
      }
      const srcJson = await srcRes.json();
      const comJson = await comRes.json();
      setSources(Array.isArray(srcJson.data) ? srcJson.data : []);
      setCommitments(Array.isArray(comJson.data) ? comJson.data : []);
    } catch {
      setError("Network error while reaching /api/context APIs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRegisterSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceName.trim()) return;
    setRegistering(true);
    setFeedback(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/context/sources`, {
        method: "POST",
        headers: getAdminHeaders(),
        credentials: "include",
        body: JSON.stringify({
          sourceType,
          name: sourceName.trim(),
          externalRef: externalRef.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ text: json.message || "Failed to register source.", type: "error" });
        return;
      }
      setFeedback({ text: `Registered source "${sourceName.trim()}".`, type: "success" });
      setExternalRef("");
      await loadAll();
    } catch {
      setFeedback({ text: "Network error registering source.", type: "error" });
    } finally {
      setRegistering(false);
    }
  };

  const handleSync = async (sourceId: string) => {
    setFeedback(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/context/sources/${sourceId}/sync`, {
        method: "POST",
        headers: getAdminHeaders(),
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ text: json.message || "Sync failed.", type: "error" });
        return;
      }
      const d = json.data;
      if (d?.error) {
        setFeedback({ text: d.error, type: "error" });
      } else {
        setFeedback({
          text: `Synced: ${d?.inserted ?? 0} inserted, ${d?.updated ?? 0} updated, ${d?.unchanged ?? 0} unchanged.`,
          type: "success",
        });
      }
      await loadAll();
    } catch {
      setFeedback({ text: "Network error during sync.", type: "error" });
    }
  };

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noteText.trim().length < 10) return;
    setExtracting(true);
    setFeedback(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/context/commitments/extract`, {
        method: "POST",
        headers: getAdminHeaders(),
        credentials: "include",
        body: JSON.stringify({
          sourceTitle: noteTitle.trim() || "Meeting Notes",
          text: noteText.trim(),
          persist: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ text: json.message || "Extraction failed.", type: "error" });
        return;
      }
      const count = Array.isArray(json.data?.commitments) ? json.data.commitments.length : 0;
      setFeedback({
        text: `Extracted ${count} item(s) using ${json.data?.extractor || "extractor"} — review below before confirming.`,
        type: "success",
      });
      setNoteTitle("");
      setNoteText("");
      await loadAll();
    } catch {
      setFeedback({ text: "Network error during commitment extraction.", type: "error" });
    } finally {
      setExtracting(false);
    }
  };

  const handleCommitmentStatus = async (id: string, status: Commitment["status"]) => {
    setFeedback(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/context/commitments/${id}`, {
        method: "PATCH",
        headers: getAdminHeaders(),
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setFeedback({ text: json.message || "Failed to update commitment.", type: "error" });
        return;
      }
      await loadAll();
    } catch {
      setFeedback({ text: "Network error updating commitment.", type: "error" });
    }
  };

  if (loading) {
    return (
      <Card className="p-6">
        <LoadingSkeleton rows={5} />
      </Card>
    );
  }

  if (error) {
    return <ErrorState title="Context Graph unavailable" description={error} onRetry={loadAll} />;
  }

  return (
    <div className="space-y-6">
      {!perms.loading && !canManage && (
        <ReadOnlyNotice roleName={perms.roleName} requiredPermission="context.manage" />
      )}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            feedback.type === "success"
              ? "border-success/25 bg-success/10 text-success"
              : "border-danger/25 bg-danger/10 text-danger"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Sources & Sync */}
      <Card className="space-y-4 p-5">
        <div className="border-b border-line pb-3">
          <h2 className="text-sm font-semibold text-text">Context Sources &amp; Connectors</h2>
          <p className="text-xs text-muted">
            Register internal or external sources. External connectors remain honestly disconnected until backend credentials are configured.
          </p>
        </div>

        <form onSubmit={handleRegisterSource} className="grid gap-3 sm:grid-cols-4">
          <select
            aria-label="Source type"
            value={sourceType}
            onChange={(e) => {
              const v = e.target.value;
              setSourceType(v);
              if (v === "internal_operations") setSourceName("Workspace Operations");
              else if (v === "internal_knowledge") setSourceName("Knowledge Runbooks");
              else if (v === "github") setSourceName("GitHub Repository");
              else if (v === "gmail") setSourceName("Gmail Inbox");
              else if (v === "teams") setSourceName("Microsoft Teams");
            }}
            className="fm-input"
          >
            <option value="internal_operations">Internal Operations</option>
            <option value="internal_knowledge">Internal Knowledge</option>
            <option value="github">GitHub (requires GITHUB_TOKEN)</option>
            <option value="gmail">Gmail (connector contract)</option>
            <option value="teams">Microsoft Teams (connector contract)</option>
          </select>
          <input
            type="text"
            placeholder="Source label"
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            className="fm-input"
            required
          />
          <input
            type="text"
            placeholder="External ref (e.g. owner/repo)"
            value={externalRef}
            onChange={(e) => setExternalRef(e.target.value)}
            className="fm-input"
          />
          <Button type="submit" size="sm" loading={registering} disabled={!canManage}>
            <Icon name="plus" className="h-3.5 w-3.5" />
            Register Source
          </Button>
        </form>

        {sources.length === 0 ? (
          <EmptyState
            icon="plug"
            title="No context sources registered"
            description="Register Internal Operations and Internal Knowledge sources to start building your context graph."
          />
        ) : (
          <div className="divide-y divide-line">
            {sources.map((src) => (
              <div
                key={src.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-text">{src.name}</span>
                    <Badge tone={src.status === "connected" ? "success" : src.status === "error" ? "danger" : "muted"}>
                      {src.status}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted">{src.source_type}</span>
                  </div>
                  {(src.last_error || src.configuration_note) && (
                    <p className="text-[11px] text-muted">{src.last_error || src.configuration_note}</p>
                  )}
                  {src.last_synced_at && (
                    <p className="font-mono text-[10px] text-muted">
                      Last synced: {new Date(src.last_synced_at).toLocaleString()}
                    </p>
                  )}
                </div>

                {src.status !== "revoked" && canManage && (
                  <Button variant="secondary" size="sm" onClick={() => handleSync(src.id)}>
                    <Icon name="refresh" className="h-3.5 w-3.5" />
                    Sync Now
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Commitment Extraction */}
      <Card className="space-y-4 p-5">
        <div className="border-b border-line pb-3">
          <h2 className="text-sm font-semibold text-text">Extract Commitments &amp; Decisions</h2>
          <p className="text-xs text-muted">
            Paste meeting notes or operational updates. Missing owners or deadlines are never invented and remain flagged for human review.
          </p>
        </div>

        <form onSubmit={handleExtract} className="space-y-3">
          <input
            type="text"
            placeholder="Source title (e.g. Weekly Engineering Sync — Dec 20)"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            className="fm-input w-full"
          />
          <textarea
            placeholder="Example: Decision: Standardize webhook retries with exponential backoff. Alice will publish the retry runbook by 2026-12-25."
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            className="fm-input h-28 w-full resize-y"
            required
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={extracting} disabled={!canManage}>
              {extracting ? "Extracting…" : "Extract for Review"}
            </Button>
          </div>
        </form>
      </Card>

      {/* Commitment Review Queue */}
      <Card className="space-y-4 p-5">
        <div className="border-b border-line pb-3">
          <h2 className="text-sm font-semibold text-text">
            Commitments, Decisions &amp; Requirements ({commitments.length})
          </h2>
          <p className="text-xs text-muted">
            Confirmed items are evaluated by the Drift Detection Engine.
          </p>
        </div>

        {commitments.length === 0 ? (
          <EmptyState
            icon="knowledge"
            title="No commitments extracted yet"
            description="Paste meeting notes above to extract structured decisions, requirements, and commitments."
          />
        ) : (
          <div className="divide-y divide-line">
            {commitments.map((c) => (
              <div
                key={c.id}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="default" className="capitalize">
                      {c.kind}
                    </Badge>
                    <Badge
                      tone={
                        c.status === "confirmed" || c.status === "fulfilled"
                          ? "success"
                          : c.status === "rejected"
                            ? "danger"
                            : "warning"
                      }
                      className="capitalize"
                    >
                      {c.status.replaceAll("_", " ")}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted">
                      {Math.round(Number(c.confidence) * 100)}% conf.
                    </span>
                  </div>
                  <div className="font-semibold text-text">{c.title}</div>
                  <div className="text-[11px] text-muted">
                    Owner: <span className="text-text">{c.owner_label || "Unstated"}</span> · Deadline:{" "}
                    <span className="text-text">
                      {c.deadline ? new Date(c.deadline).toISOString().slice(0, 10) : "Unstated"}
                    </span>
                  </div>
                  {c.ambiguity_notes && (
                    <p className="text-[11px] text-warning">{c.ambiguity_notes}</p>
                  )}
                </div>

                {c.status === "pending_review" && canManage && (
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => handleCommitmentStatus(c.id, "rejected")}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleCommitmentStatus(c.id, "confirmed")}
                    >
                      Confirm
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
