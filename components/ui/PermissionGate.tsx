"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icons";

export function ReadOnlyNotice({
  roleName,
  requiredPermission,
}: {
  roleName?: string | null;
  requiredPermission: string;
}) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-subtle px-4 py-3 text-xs text-muted"
    >
      <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-link" />
      <p>
        <span className="font-semibold text-text">Read-only access</span>
        {roleName ? ` (${roleName})` : ""}. Mutating actions require the{" "}
        <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text border border-line">
          {requiredPermission}
        </code>{" "}
        permission. Backend authorization enforces this on every request.
      </p>
    </div>
  );
}

export function PermissionGate({
  allowed,
  fallback = null,
  children,
}: {
  allowed: boolean;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  return <>{allowed ? children : fallback}</>;
}
