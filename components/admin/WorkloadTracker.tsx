"use client";

import { useState, useEffect, useCallback } from "react";
import { getAdminHeaders, getAdminAuthToken } from "@/lib/auth-client";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatCard,
} from "@/components/ui/AdminPrimitives";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icons";

interface MemberWorkload {
  userId: string;
  name: string;
  email: string;
  assignedHours: number;
  completedHours: number;
  capacityHours: number;
  utilizationRate: number;
  isOverloaded: boolean;
  activeTaskCount: number;
}

export function WorkloadTracker() {
  const [workload, setWorkload] = useState<MemberWorkload[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkload = useCallback(async () => {
    const token = getAdminAuthToken();
    if (!token) {
      setWorkload([]);
      setError("Sign in with an API session token to load live team workload.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/operations/workload", {
        headers: getAdminHeaders(),
      });
      if (!res.ok) {
        setWorkload([]);
        setError(`Unable to load workload metrics (HTTP ${res.status}).`);
        return;
      }
      const data = await res.json();
      setWorkload(Array.isArray(data.data) ? data.data : []);
    } catch {
      setWorkload([]);
      setError("Network error while reaching /api/operations/workload.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkload();
  }, [loadWorkload]);

  const totalAssigned = workload.reduce((acc, m) => acc + m.assignedHours, 0);
  const totalCapacity = workload.reduce((acc, m) => acc + m.capacityHours, 0);
  const avgUtilization =
    totalCapacity > 0 ? Math.round((totalAssigned / totalCapacity) * 100) : 0;
  const overloadedCount = workload.filter((m) => m.isOverloaded).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Team utilization"
          value={`${avgUtilization}%`}
          hint="Of total weekly capacity"
          icon="workload"
        />
        <StatCard
          label="Assigned hours"
          value={`${totalAssigned}h`}
          hint={`Across ${totalCapacity}h capacity pool`}
          icon="clock"
        />
        <StatCard
          label="Overallocated members"
          value={overloadedCount}
          hint="Above 100% weekly capacity"
          tone={overloadedCount > 0 ? "danger" : "success"}
          icon="alert"
        />
        <StatCard
          label="Capacity posture"
          value={
            workload.length === 0
              ? "—"
              : overloadedCount > 0
                ? "Strained"
                : "Balanced"
          }
          hint={
            workload.length === 0
              ? "No team records loaded"
              : `${workload.length} team member${workload.length === 1 ? "" : "s"} tracked`
          }
          tone={
            workload.length === 0
              ? "default"
              : overloadedCount > 0
                ? "warning"
                : "success"
          }
          icon="teams"
        />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-text">
              Team Workload Distribution
            </h2>
            <p className="text-xs text-muted">
              Engineering hours compared against weekly capacity quotas.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={loadWorkload}>
            <Icon name="refresh" className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        <div className="p-5">
          {loading ? (
            <LoadingSkeleton rows={4} />
          ) : error ? (
            <ErrorState
              title="Workload data unavailable"
              description={error}
              onRetry={loadWorkload}
            />
          ) : workload.length === 0 ? (
            <EmptyState
              icon="workload"
              title="No workload metrics yet"
              description="Assign tasks with estimated hours to workspace members to see capacity utilization here."
            />
          ) : (
            <div className="divide-y divide-line">
              {workload.map((m) => (
                <div
                  key={m.userId}
                  className="flex flex-col justify-between gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-[200px] items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-signal">
                      {(m.name || m.email || "?").charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-text">
                        <span className="truncate">{m.name}</span>
                        {m.isOverloaded && (
                          <Badge tone="danger">Overloaded</Badge>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-muted">
                        {m.email}
                      </div>
                    </div>
                  </div>

                  <div className="max-w-md flex-1 space-y-1.5">
                    <div className="flex justify-between font-mono text-xs">
                      <span className="text-muted">
                        {m.assignedHours}h assigned / {m.capacityHours}h capacity
                      </span>
                      <span
                        className={
                          m.isOverloaded
                            ? "font-semibold text-danger"
                            : "text-signal"
                        }
                      >
                        {m.utilizationRate}%
                      </span>
                    </div>
                    <div className="bar">
                      <i
                        style={{
                          width: `${Math.min(100, m.utilizationRate)}%`,
                          ...(m.isOverloaded
                            ? { background: "var(--color-danger)" }
                            : m.utilizationRate > 85
                              ? { background: "var(--color-warning)" }
                              : {}),
                        }}
                      />
                    </div>
                  </div>

                  <div className="text-right font-mono text-xs">
                    <div className="font-semibold text-text">
                      {m.activeTaskCount}
                    </div>
                    <div className="text-[10px] text-muted">Active Tasks</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
