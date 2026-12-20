"use client";

import { useState, useEffect, useCallback } from "react";
import { getApiBaseUrl } from "@/lib/api-client";
import { getAdminAuthToken } from "@/lib/auth-client";
import { Badge, Card } from "@/components/ui/AdminPrimitives";

interface AuthMethodsState {
  email: string;
  role: string;
  hasPassword: boolean;
  passwordSetAt: string | null;
  hasGoogleLinked: boolean;
}

const PASSWORD_RULES = [
  { id: "len", label: "At least 10 characters", test: (v: string) => v.length >= 10 },
  { id: "lower", label: "One lowercase letter", test: (v: string) => /[a-z]/.test(v) },
  { id: "upper", label: "One uppercase letter", test: (v: string) => /[A-Z]/.test(v) },
  { id: "num", label: "One number", test: (v: string) => /[0-9]/.test(v) },
];

export function AccountPasswordCard() {
  const [authState, setAuthState] = useState<AuthMethodsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const loadAuthState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = getAdminAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${getApiBaseUrl()}/api/auth/me`, {
        headers,
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setError(`Unable to load account security status (HTTP ${res.status}).`);
        return;
      }
      const json = await res.json();
      const user = json.data?.user;
      const methods = json.data?.authMethods;
      if (user) {
        setAuthState({
          email: String(user.email || ""),
          role: String(user.role || "member"),
          hasPassword: Boolean(methods?.hasPassword),
          passwordSetAt: methods?.passwordSetAt || null,
          hasGoogleLinked: Boolean(methods?.hasGoogleLinked),
        });
      }
    } catch {
      setError("Network error while loading account security details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthState();
  }, [loadAuthState]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (authState?.hasPassword && !currentPassword) {
      setFeedback({ text: "Enter your current password to continue.", type: "error" });
      return;
    }
    const failingRule = PASSWORD_RULES.find((r) => !r.test(newPassword));
    if (failingRule) {
      setFeedback({ text: `Password requirement not met: ${failingRule.label}.`, type: "error" });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ text: "New password and confirmation do not match.", type: "error" });
      return;
    }

    setSubmitting(true);
    try {
      const token = getAdminAuthToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${getApiBaseUrl()}/api/auth/password/set`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          currentPassword: authState?.hasPassword ? currentPassword : undefined,
          newPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          text: json.message || `Failed to save password (HTTP ${res.status}).`,
          type: "error",
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFeedback({
        text:
          json.data?.mode === "set_initial"
            ? "Password set. You can now sign in with either email + password or Google OAuth. Your Google link and Owner role remain intact."
            : "Password updated. Your Google OAuth link and workspace role remain intact.",
        type: "success",
      });
      await loadAuthState();
    } catch {
      setFeedback({ text: "Network error while saving your password.", type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-text">
            Account &amp; Password Security
          </h2>
          <p className="mt-1 text-xs text-muted">
            Set a password for your existing account so you can sign in with either Google OAuth or email and password.
          </p>
        </div>
        {authState && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={authState.hasGoogleLinked ? "success" : "muted"}>
              {authState.hasGoogleLinked ? "Google linked" : "Google not linked"}
            </Badge>
            <Badge tone={authState.hasPassword ? "success" : "warning"}>
              {authState.hasPassword ? "Password set" : "Password not set"}
            </Badge>
          </div>
        )}
      </div>

      {loading && (
        <p className="text-xs text-muted">Checking linked sign-in methods…</p>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded-lg border border-danger-soft bg-danger-soft/40 px-3.5 py-2.5 text-xs text-danger"
        >
          {error}
        </div>
      )}

      {!loading && authState && (
        <>
          <div className="rounded-lg border border-line bg-surface-subtle px-3.5 py-2.5 text-xs text-muted">
            Signed in as <span className="font-medium text-text">{authState.email}</span>
            {authState.passwordSetAt && (
              <>
                {" "}&middot; Password last updated{" "}
                <span className="tabular-nums text-text">
                  {new Date(authState.passwordSetAt).toLocaleDateString()}
                </span>
              </>
            )}
          </div>

          <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
            {authState.hasPassword && (
              <div>
                <label
                  htmlFor="acct-current-password"
                  className="block text-xs font-medium text-text"
                >
                  Current password
                </label>
                <input
                  id="acct-current-password"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-text focus:border-link focus:outline-none"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="acct-new-password"
                  className="block text-xs font-medium text-text"
                >
                  {authState.hasPassword ? "New password" : "Set password"}
                </label>
                <button
                  type="button"
                  onClick={() => setShowPasswords((p) => !p)}
                  className="text-[11px] font-medium text-link hover:underline cursor-pointer"
                >
                  {showPasswords ? "Hide passwords" : "Show passwords"}
                </button>
              </div>
              <input
                id="acct-new-password"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Create a strong password"
                className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-text focus:border-link focus:outline-none"
              />
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {PASSWORD_RULES.map((rule) => {
                  const ok = rule.test(newPassword);
                  return (
                    <li
                      key={rule.id}
                      className={`flex items-center gap-1.5 text-[11px] ${
                        ok ? "text-success" : "text-muted"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${
                          ok ? "bg-success" : "bg-line-strong"
                        }`}
                      />
                      <span>{rule.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div>
              <label
                htmlFor="acct-confirm-password"
                className="block text-xs font-medium text-text"
              >
                Confirm password
              </label>
              <input
                id="acct-confirm-password"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-text focus:border-link focus:outline-none"
              />
            </div>

            {feedback && (
              <div
                role={feedback.type === "error" ? "alert" : "status"}
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  feedback.type === "error"
                    ? "border-danger-soft bg-danger-soft/40 text-danger"
                    : "border-success-soft bg-success-soft/40 text-success"
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-purple px-4 text-xs font-semibold text-cream transition-opacity hover:opacity-92 disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? "Saving…"
                : authState.hasPassword
                  ? "Update Password"
                  : "Set Password"}
            </button>
          </form>
        </>
      )}
    </Card>
  );
}
