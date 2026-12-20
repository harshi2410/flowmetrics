"use client";

import { useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getApiBaseUrl } from "@/lib/api-client";

export default function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = use(searchParams);
  const router = useRouter();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError("Reset token is missing from the link.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/auth/password/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "Unable to reset password.");
        return;
      }
      setDone(true);
      setTimeout(() => router.push("/"), 1600);
    } catch {
      setError("Network error while resetting password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="flex min-h-[100dvh] items-center justify-center px-5 py-10"
      style={{
        background:
          "radial-gradient(circle at 75% 20%, rgba(133,79,108,0.2), transparent 45%), linear-gradient(145deg, #0d0210 0%, #190019 52%, #12041d 100%)",
      }}
    >
      <main className="w-full max-w-[416px] rounded-2xl border border-[#DFB6B2]/18 bg-[#1B0823]/78 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-8">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#FFE9DF]">
          <span className="logo-mark" aria-hidden="true" />
          <span>Flowmetrics</span>
        </div>

        <h1 className="mt-5 font-display text-xl font-semibold text-[#FFE9DF]">
          Reset your password
        </h1>
        <p className="mt-1 text-xs text-[#DFB6B2]/75">
          Choose a strong password (10+ characters, upper, lower, and a number). Your Google OAuth link stays intact.
        </p>

        {done ? (
          <div className="mt-6 space-y-4">
            <div
              role="status"
              className="rounded-xl border border-[#4ade80]/30 bg-[#14532d]/35 px-3.5 py-3 text-xs text-[#FFE9DF]"
            >
              Password reset complete. Redirecting you to sign in…
            </div>
            <Link
              href="/"
              className="block text-center text-xs font-medium text-[#FFE9DF] underline-offset-4 hover:underline"
            >
              Return to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="reset-password" className="text-xs font-medium text-[#FBE4D8]">
                  New password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="text-[11px] font-medium text-[#DFB6B2]/75 hover:text-[#FFE9DF] cursor-pointer"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="reset-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 10 characters"
                className="fm-auth-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="reset-confirm" className="text-xs font-medium text-[#FBE4D8]">
                Confirm password
              </label>
              <input
                id="reset-confirm"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="fm-auth-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#ee7d97]/35 bg-[#9b233f]/25 px-3.5 py-2.5 text-xs text-[#FFE9DF]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !token}
              className="fm-auth-submit w-full rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {submitting ? "Resetting…" : "Reset Password"}
            </button>

            <p className="text-center text-xs text-[#DFB6B2]/70">
              <Link href="/" className="font-medium text-[#FFE9DF] hover:underline">
                Back to sign in
              </Link>
            </p>
          </form>
        )}
      </main>
    </div>
  );
}
