"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { login } from "@/lib/auth";
import { Button } from "@/components/ui/Button";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      // 1. Authenticate against Backend API for cryptographic JWT
      let accessToken = "";
      try {
        const authRes = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password: password.trim() }),
        });
        if (authRes.ok) {
          const authData = await authRes.json();
          if (authData.data?.token) {
            accessToken = authData.data.token;
          }
        }
      } catch {
        // Fallback to Supabase
      }

      // If backend login wasn't direct, check Supabase
      if (!accessToken) {
        try {
          const { data } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password: password.trim(),
          });
          if (data?.session?.access_token) {
            accessToken = data.session.access_token;
          }
        } catch {
          // ignore
        }
      }

      // Save verified token and active organization to localStorage for API requests
      if (typeof window !== "undefined" && accessToken) {
        localStorage.setItem("flowmetrics_admin_token", accessToken);
        localStorage.setItem("flowmetrics_token", accessToken);
        localStorage.setItem("flowmetrics_admin_email", email.trim());
        try {
          const orgRes = await fetch("/api/organizations", {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (orgRes.ok) {
            const orgJson = await orgRes.json();
            const firstOrg = orgJson.data?.[0];
            if (firstOrg) {
              localStorage.setItem(
                "flowmetrics_current_org",
                JSON.stringify({
                  id: firstOrg.id,
                  name: firstOrg.name,
                  slug: firstOrg.slug,
                  role: firstOrg.user_role || "Owner",
                })
              );
            }
          }
        } catch {
          // ignore
        }
      }

      // 2. Call server login action for session cookie
      const formData = new FormData();
      formData.set("email", email.trim());
      formData.set("password", password.trim());
      const result = await login(undefined, formData);

      if (result?.error) {
        setError(result.error);
        setLoading(false);
        return;
      }

      router.push("/admin");
    } catch (err) {
      if ((err as Error).message?.includes("NEXT_REDIRECT")) {
        return;
      }
      setError((err as Error).message || "Authentication failed");
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink px-5 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex items-center justify-center gap-2.5 font-display text-lg font-semibold tracking-tight text-text">
          <span className="logo-mark" aria-hidden="true" />
          <span>Flowmetrics</span>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-7 shadow-md">
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            Sign in to workspace
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            Operational Intelligence Workspace &amp; Administration.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
            <div>
              <label htmlFor="email" className="text-xs font-medium text-text">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="fm-input mt-1.5 w-full"
              />
            </div>
            <div>
              <label htmlFor="password" className="text-xs font-medium text-text">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="fm-input mt-1.5 w-full"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-medium text-danger"
              >
                {error}
              </p>
            )}

            <Button type="submit" className="mt-2 w-full" loading={loading}>
              {loading ? "Signing in…" : "Sign In"}
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
