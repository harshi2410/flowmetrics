"use client";

import { useState, useEffect } from "react";
import { getAdminHeaders, getAdminAuthToken } from "@/lib/auth-client";

interface EvalItem {
  id: string;
  test_suite_name: string;
  test_scenario: string;
  score: number | string;
  passed: boolean;
  reasoning?: string;
  actual_output: Record<string, any>;
  expected_output: Record<string, any>;
  created_at: string;
}

export function EvaluationsDeck() {
  const [evals, setEvals] = useState<EvalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [suiteName, setSuiteName] = useState("Enterprise Benchmark Suite");
  const [summaryMeta, setSummaryMeta] = useState<{
    avgLatencyMs?: number;
    p95LatencyMs?: number;
    totalTokens?: number;
  } | null>(null);

  const loadEvals = async () => {
    const token = getAdminAuthToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/agents/evaluations", { headers: getAdminHeaders() });
      if (res.ok) {
        const json = await res.json();
        setEvals(json.data || []);
      }
    } catch (err) {
      console.error("Failed to load evaluations:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEvals();
  }, []);

  const handleRun = async () => {
    setRunning(true);
    try {
      const res = await fetch("/api/agents/evaluations/run", {
        method: "POST",
        headers: getAdminHeaders(),
        body: JSON.stringify({ suiteName }),
      });
      if (res.ok) {
        const json = await res.json();
        setEvals(json.data || []);
        if (json.meta) {
          setSummaryMeta({
            avgLatencyMs: json.meta.avgLatencyMs,
            p95LatencyMs: json.meta.p95LatencyMs,
            totalTokens: json.meta.totalTokens,
          });
        }
      }
    } catch (err) {
      console.error("Failed to run benchmark suite:", err);
    } finally {
      setRunning(false);
    }
  };

  const passedCount = evals.filter((e) => e.passed).length;
  const passRate = evals.length > 0 ? Math.round((passedCount / evals.length) * 100) : 0;
  const avgScore =
    evals.length > 0
      ? (evals.reduce((acc, curr) => acc + Number(curr.score || 0), 0) / evals.length).toFixed(1)
      : "0.0";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-text">Agent Benchmark Evaluations</h2>
          <p className="text-xs text-muted">
            Continuous regression benchmarking comparing autonomous agent decisions against gold-standard baselines.
          </p>
        </div>

        <button
          onClick={handleRun}
          disabled={running}
          className="inline-flex items-center gap-2 rounded-md bg-signal px-3.5 py-1.5 text-xs font-semibold text-signal-text hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
        >
          {running ? "Executing Suite…" : "Run Evaluation Suite"}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4 space-y-1">
          <span className="text-xs text-muted uppercase font-mono">Benchmark Pass Rate</span>
          <div className="text-2xl font-bold font-mono text-signal">{passRate}%</div>
          <p className="text-[11px] text-muted">{passedCount} of {evals.length} test cases passed</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 space-y-1">
          <span className="text-xs text-muted uppercase font-mono">Mean Classification Score</span>
          <div className="text-2xl font-bold font-mono text-text">{avgScore} / 100</div>
          <p className="text-[11px] text-muted">Priority, domain & safety rubric</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 space-y-1">
          <span className="text-xs text-muted uppercase font-mono">Run Telemetry</span>
          <div className="text-sm font-semibold text-text truncate mt-1">
            {summaryMeta
              ? `Avg ${summaryMeta.avgLatencyMs}ms (p95: ${summaryMeta.p95LatencyMs}ms)`
              : suiteName}
          </div>
          <p className="text-[11px] text-muted font-mono">
            {summaryMeta ? `${summaryMeta.totalTokens} total tokens` : "Regression test baseline"}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted animate-pulse">
          Loading benchmark outcomes from database…
        </div>
      ) : evals.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">
          No evaluations logged yet. Click &quot;Run Evaluation Suite&quot; above to run automated regression checks.
        </div>
      ) : (
        <div className="space-y-4">
          {evals.map((item) => {
            const numericScore = Math.round(Number(item.score || 0));
            return (
              <div
                key={item.id}
                className="rounded-xl border border-line bg-surface p-5 space-y-3 hover:border-signal/30 transition-colors"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <span className={`tag ${item.passed ? "" : "d"}`}>
                      {item.passed ? "PASSED" : "FAILED"}
                    </span>
                    <h3 className="text-sm font-semibold text-text font-mono">
                      {item.test_scenario || item.test_suite_name}
                    </h3>
                  </div>
                  <span className="font-mono text-xs text-muted">
                    Score: <span className="text-signal font-semibold">{numericScore}/100</span>
                  </span>
                </div>

                {item.reasoning && (
                  <p className="text-xs text-muted">{item.reasoning}</p>
                )}

                <div className="grid gap-3 sm:grid-cols-2 pt-2 text-xs font-mono">
                  <div className="rounded-lg border border-line bg-ink/60 p-3 space-y-1">
                    <span className="text-muted block text-[11px] font-semibold uppercase">Actual Agent Decision</span>
                    <pre className="overflow-x-auto text-text text-[11px]">
                      {JSON.stringify(item.actual_output, null, 2)}
                    </pre>
                  </div>
                  <div className="rounded-lg border border-line bg-ink/60 p-3 space-y-1">
                    <span className="text-muted block text-[11px] font-semibold uppercase">Expected Gold Standard</span>
                    <pre className="overflow-x-auto text-text text-[11px]">
                      {JSON.stringify(item.expected_output, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
