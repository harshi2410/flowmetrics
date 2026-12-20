"use client";

import { useState, useEffect, useCallback } from "react";
import { getAdminAuthToken, getAdminHeaders } from "@/lib/auth-client";

export interface CallerPermissionsState {
  organizationId: string | null;
  organizationSlug: string | null;
  organizationName: string | null;
  roleId: string | null;
  roleName: string | null;
  permissions: string[];
  loading: boolean;
  error: string | null;
}

const INITIAL_STATE: CallerPermissionsState = {
  organizationId: null,
  organizationSlug: null,
  organizationName: null,
  roleId: null,
  roleName: null,
  permissions: [],
  loading: true,
  error: null,
};

function resolveCurrentOrgId(): string {
  if (typeof window === "undefined") return "flowmetrics-hq";
  try {
    const raw = localStorage.getItem("flowmetrics_current_org");
    if (raw) {
      const parsed = JSON.parse(raw) as { id?: string; slug?: string };
      if (parsed.id) return parsed.id;
      if (parsed.slug) return parsed.slug;
    }
  } catch {
    // ignore storage errors
  }
  return "flowmetrics-hq";
}

/**
 * Fetches caller's DB-resolved role & permissions from the backend.
 * Fail-closed: until loaded, write/admin permission checks return false.
 * UI checks only improve UX; backend middleware enforces every real call.
 */
export function usePermissions() {
  const [state, setState] = useState<CallerPermissionsState>(INITIAL_STATE);

  useEffect(() => {
    let cancelled = false;

    async function fetchPermissions() {
      const token = getAdminAuthToken();
      if (!token) {
        if (!cancelled) {
          setState({ ...INITIAL_STATE, loading: false, error: "Not authenticated with API token." });
        }
        return;
      }

      const orgId = resolveCurrentOrgId();
      try {
        const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/me/permissions`, {
          headers: getAdminHeaders(),
        });
        if (!res.ok) {
          if (!cancelled) {
            setState({ ...INITIAL_STATE, loading: false, error: `HTTP ${res.status}` });
          }
          return;
        }
        const json = await res.json();
        const data = json.data as {
          organizationId?: string;
          organizationSlug?: string;
          organizationName?: string;
          roleId?: string;
          roleName?: string;
          permissions?: string[];
        };
        if (!cancelled && data) {
          setState({
            organizationId: data.organizationId || null,
            organizationSlug: data.organizationSlug || null,
            organizationName: data.organizationName || null,
            roleId: data.roleId || null,
            roleName: data.roleName || null,
            permissions: Array.isArray(data.permissions) ? data.permissions : [],
            loading: false,
            error: null,
          });
        }
      } catch {
        if (!cancelled) {
          setState({ ...INITIAL_STATE, loading: false, error: "Network error" });
        }
      }
    }

    void fetchPermissions();
    return () => {
      cancelled = true;
    };
  }, []);

  const hasPermission = useCallback(
    (permission: string) =>
      state.permissions.includes("*") || state.permissions.includes(permission),
    [state.permissions]
  );

  const hasAnyPermission = useCallback(
    (required: string[]) =>
      state.permissions.includes("*") ||
      required.some((p) => state.permissions.includes(p)),
    [state.permissions]
  );

  return {
    ...state,
    hasPermission,
    hasAnyPermission,
  };
}
