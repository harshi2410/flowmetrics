"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/Button";
import { getAdminAuthToken } from "@/lib/auth-client";
import { getApiBaseUrl } from "@/lib/api-client";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/AdminPrimitives";

interface OrgData {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  timezone: string;
  status: string;
  created_at?: string;
  user_role?: string;
  membership?: {
    roleName: string;
    roleId: string;
  };
}

export function OrganizationSettings() {
  const [org, setOrg] = useState<OrgData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [logoUrl, setLogoUrl] = useState("");
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    const syncTheme = () => {
      const saved = localStorage.getItem("theme");
      setTheme(saved === "dark" || saved === "light" ? saved : "light");
    };
    syncTheme();
    window.addEventListener("theme-change", syncTheme);
    window.addEventListener("storage", syncTheme);
    return () => {
      window.removeEventListener("theme-change", syncTheme);
      window.removeEventListener("storage", syncTheme);
    };
  }, []);

  const handleThemeSelect = (nextTheme: "dark" | "light") => {
    setTheme(nextTheme);
    localStorage.setItem("theme", nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    window.dispatchEvent(new Event("theme-change"));
  };

  const loadOrg = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const token = getAdminAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${getApiBaseUrl()}/api/organizations`, {
        headers,
        credentials: "include",
      });
      if (!res.ok) {
        setOrg(null);
        setLoadError(`Unable to load organization profile (HTTP ${res.status}).`);
        return;
      }
      const json = await res.json();
      const first: OrgData | undefined = Array.isArray(json.data)
        ? json.data[0]
        : undefined;
      if (first) {
        setOrg(first);
        setName(first.name);
        setSlug(first.slug);
        setTimezone(first.timezone || "UTC");
        setLogoUrl(first.logo_url || "");
        try {
          localStorage.setItem(
            "flowmetrics_current_org",
            JSON.stringify({
              id: first.id,
              name: first.name,
              slug: first.slug,
              role: first.user_role || first.membership?.roleName || null,
            })
          );
        } catch {
          // ignore
        }
      } else {
        setOrg(null);
      }
    } catch {
      setOrg(null);
      setLoadError("Network error while reaching /api/organizations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrg();
  }, [loadOrg]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!org) return;

    setSaving(true);
    setStatusMessage(null);

    try {
      const token = getAdminAuthToken();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Organization-Id": org.slug || org.id,
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${getApiBaseUrl()}/api/organizations/${org.slug || org.id}`, {
        method: "PUT",
        headers,
        credentials: "include",
        body: JSON.stringify({
          name: name.trim(),
          timezone,
          logoUrl: logoUrl.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(
          errJson.message || "Failed to update organization settings"
        );
      }

      setOrg((prev) =>
        prev
          ? {
              ...prev,
              name: name.trim(),
              timezone,
              logo_url: logoUrl.trim() || null,
            }
          : prev
      );
      setStatusMessage({
        text: "Organization profile updated successfully.",
        type: "success",
      });
      try {
        localStorage.setItem(
          "flowmetrics_current_org",
          JSON.stringify({
            id: org.id,
            name: name.trim(),
            slug,
            role: org.user_role || org.membership?.roleName || null,
          })
        );
      } catch {
        // ignore
      }
    } catch (err: unknown) {
      setStatusMessage({
        text: err instanceof Error ? err.message : "Failed to save settings.",
        type: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const roleLabel = org?.user_role || org?.membership?.roleName || null;

  return (
    <div className="max-w-4xl space-y-6">
      {loading ? (
        <Card className="p-6">
          <LoadingSkeleton rows={4} />
        </Card>
      ) : loadError ? (
        <ErrorState
          title="Organization profile unavailable"
          description={loadError}
          onRetry={loadOrg}
        />
      ) : !org ? (
        <EmptyState
          icon="settings"
          title="No organization assigned"
          description="Your account is not linked to any organization workspace yet."
        />
      ) : (
        <>
          <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-purple text-lg font-semibold text-cream-light">
                {name.slice(0, 2).toUpperCase() || "FM"}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-semibold text-text">
                    {org.name}
                  </h2>
                  <Badge tone="success" className="capitalize">
                    {org.status}
                  </Badge>
                </div>
                <p className="mt-0.5 font-mono text-xs text-muted">
                  Slug: <span className="font-medium text-text">/{org.slug}</span>
                  {roleLabel && (
                    <>
                      {" "}
                      &middot; Role:{" "}
                      <span className="font-semibold text-signal">
                        {roleLabel}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {org.created_at && (
              <div className="text-xs text-muted">
                Created{" "}
                {new Date(org.created_at).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </div>
            )}
          </Card>

          <Card className="p-5 sm:p-6">
            <form onSubmit={handleSave} className="space-y-5">
              <div className="border-b border-line pb-4">
                <h3 className="font-display text-base font-semibold text-text">
                  Workspace Profile &amp; General Settings
                </h3>
                <p className="text-xs text-muted">
                  Configure your organization&apos;s identity and regional defaults.
                </p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="org-name"
                    className="text-xs font-medium text-text"
                  >
                    Organization name
                  </label>
                  <input
                    id="org-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Organization name"
                    className="fm-input mt-1.5 w-full"
                  />
                </div>

                <div>
                  <label
                    htmlFor="org-slug"
                    className="text-xs font-medium text-text"
                  >
                    Organization slug (immutable)
                  </label>
                  <input
                    id="org-slug"
                    type="text"
                    readOnly
                    disabled
                    value={slug}
                    className="fm-input mt-1.5 w-full cursor-not-allowed bg-surface-subtle font-mono text-muted"
                  />
                </div>

                <div>
                  <label
                    htmlFor="org-timezone"
                    className="text-xs font-medium text-text"
                  >
                    Default timezone
                  </label>
                  <select
                    id="org-timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="fm-input mt-1.5 w-full"
                  >
                    <option value="America/New_York">
                      Eastern Time (US &amp; Canada) — America/New_York
                    </option>
                    <option value="America/Chicago">
                      Central Time (US &amp; Canada) — America/Chicago
                    </option>
                    <option value="America/Denver">
                      Mountain Time (US &amp; Canada) — America/Denver
                    </option>
                    <option value="America/Los_Angeles">
                      Pacific Time (US &amp; Canada) — America/Los_Angeles
                    </option>
                    <option value="Europe/London">London — Europe/London</option>
                    <option value="Europe/Berlin">
                      Central European — Europe/Berlin
                    </option>
                    <option value="Asia/Tokyo">Tokyo — Asia/Tokyo</option>
                    <option value="Asia/Kolkata">India — Asia/Kolkata</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="org-logo"
                    className="text-xs font-medium text-text"
                  >
                    Brand logo URL (optional)
                  </label>
                  <input
                    id="org-logo"
                    type="url"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://example.com/logo.png"
                    className="fm-input mt-1.5 w-full"
                  />
                </div>
              </div>

              {statusMessage && (
                <div
                  role={statusMessage.type === "error" ? "alert" : "status"}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    statusMessage.type === "success"
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-danger/30 bg-danger/10 text-danger"
                  }`}
                >
                  {statusMessage.text}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-line pt-4">
                <Button type="submit" size="sm" loading={saving}>
                  {saving ? "Saving changes…" : "Save changes"}
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}

      {/* Appearance & Theme Selector (always available locally) */}
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="border-b border-line pb-3">
          <h3 className="font-display text-base font-semibold text-text">
            Appearance &amp; Theme
          </h3>
          <p className="text-xs text-muted">
            Select your preferred surface theme. Preference syncs across browser tabs.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleThemeSelect("light")}
            className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
              theme === "light"
                ? "border-link bg-surface-subtle ring-1 ring-link/30"
                : "border-line bg-surface hover:border-line-strong"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-text">
                Warm Cream (Light)
              </span>
              {theme === "light" && <Badge tone="default">Active</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted">
              Warm white and soft cream surfaces with deep plum accents.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleThemeSelect("dark")}
            className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
              theme === "dark"
                ? "border-link bg-surface-subtle ring-1 ring-link/30"
                : "border-line bg-surface hover:border-line-strong"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-text">
                Obsidian Plum (Dark)
              </span>
              {theme === "dark" && <Badge tone="default">Active</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted">
              Deep plum surfaces with rose blush highlights for low-light environments.
            </p>
          </button>
        </div>
      </Card>
    </div>
  );
}
