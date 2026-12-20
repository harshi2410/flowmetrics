"use client";

import { useState, useEffect, useCallback } from "react";
import { getAdminAuthToken, getAdminHeaders } from "@/lib/auth-client";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/ui/AdminPrimitives";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icons";

interface InvestigationRow {
  id: string;
  finding_id: string | null;
  project_id: string | null;
  title: string;
  summary: string;
  analysis_mode: "rules_based" | "llm_summarized";
  status: string;
  linked_records: Array<{ type: string; id: string; label: string }>;
  suggested_actions: string[];
  evidence_bundle?: Record<string, Array<Record<string, unknown>>>;
  autonomous_execution_allowed: boolean;
  created_at: string;
}

export function InvestigationsConsole() {
  const [items, setItems] = useState<InvestigationRow[]>([]);
  const [selected, setSelected] = useState<InvestigationRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    const token = getAdminAuthToken();
    if (!token) {
      setError("Sign in with an API session token to view investigations.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/drift/investigations", { headers: getAdminHeaders() });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.message || `Failed to load investigations (HTTP ${res.status}).`);
        return;
      }
      const json = await res.json();
      const rows = Array.isArray(json.data) ? (json.data as InvestigationRow[]) : [];
      setItems(rows);
      if (rows.length > 0 && !selected) setSelected(rows[0]);
    } catch {
      setError("Network error while reaching /api/drift/investigations.");
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openDetail = async (item: InvestigationRow) => {
    setSelected(item);
    try {
      const res = await fetch(`/api/drift/investigations/${item.id}`, {
        headers: getAdminHeaders(),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.data) setSelected(json.data as InvestigationRow);
      }
    } catch {
      // keep summary row visible
    }
  };

  if (loading) return <TableSkeleton rows={5} />;
  if (error) return <ErrorState title="Investigations unavailable" description={error} onRetry={loadList} />;
  if (items.length === 0) {
    return (
      <EmptyState
        icon="search"
        title="No investigations recorded"
        description="Open a finding in Drift and select Prepare Investigation to assemble an evidence-backed report."
        actionLabel="Go to Drift"
        actionHref="/admin/drift"
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
      {/* Dense Table */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <span className="text-xs font-medium text-muted tabular-nums">
            {items.length} investigation{items.length === 1 ? "" : "s"}
          </span>
          <Button variant="secondary" size="sm" onClick={loadList}>
            <Icon name="refresh" className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 border-b border-line bg-surface-subtle text-[11px] font-medium text-muted">
              <tr>
                <th className="px-4 py-2">Report</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((row) => {
                const active = selected?.id === row.id;
                return (
                  <tr
                    key={row.id}
                    onClick={() => void openDetail(row)}
                    className={`cursor-pointer transition-colors ${
                      active ? "bg-surface-subtle" : "hover:bg-surface-subtle/60"
                    }`}
                  >
                    <td className="px-4 py-2.5 font-medium text-text">{row.title}</td>
                    <td className="px-3 py-2.5 text-xs text-muted">
                      {row.analysis_mode === "rules_based" ? "Rules-based" : "LLM summary"}
                    </td>
                    <td className="px-3 py-2.5 text-xs capitalize text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-link" aria-hidden="true" />
                        {row.status}
                      </span>
                    </td>
                    <td
                      className="px-3 py-2.5 text-right text-xs text-muted tabular-nums"
                      title={row.created_at}
                    >
                      {new Date(row.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Split-Pane Detail */}
      <div className="rounded-lg border border-line bg-surface p-5">
        {!selected ? (
          <p className="text-xs text-muted">Select an investigation to inspect its evidence report.</p>
        ) : (
          <div className="space-y-4 text-[13px]">
            <div className="border-b border-line pb-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-text">{selected.title}</h2>
                <span className="rounded border border-line bg-surface-subtle px-2 py-0.5 text-[11px] text-muted">
                  {selected.analysis_mode === "rules_based" ? "Rules-based" : "LLM summary"}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted">
                Autonomous execution disabled. Proposed changes require explicit approval.
              </p>
            </div>

            <p className="leading-relaxed text-text">{selected.summary}</p>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                Linked records ({selected.linked_records?.length || 0})
              </h3>
              <ul className="mt-2 divide-y divide-line rounded-md border border-line">
                {(selected.linked_records || []).map((rec, i) => (
                  <li key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="font-medium text-text">{rec.label}</span>
                    <span className="font-mono text-[11px] text-muted">{rec.type}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                Suggested next steps
              </h3>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-text">
                {(selected.suggested_actions || []).map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
