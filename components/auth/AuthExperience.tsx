"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { login } from "@/lib/auth";
import { getApiBaseUrl } from "@/lib/api-client";

interface AuthExperienceProps {
  googleOAuthConfigured?: boolean;
  initialAuthError?: string;
}

type OAuthStatus = "checking" | "configured" | "unconfigured" | "unreachable";

const PARTICLES = [
  { left: "12%", top: "18%", size: 3, delay: "0s", dur: "6.5s" },
  { left: "26%", top: "74%", size: 2.5, delay: "1.4s", dur: "8s" },
  { left: "44%", top: "24%", size: 2, delay: "0.7s", dur: "7.2s" },
  { left: "62%", top: "14%", size: 3, delay: "2.1s", dur: "9s" },
  { left: "78%", top: "82%", size: 2.5, delay: "0.9s", dur: "7.6s" },
  { left: "88%", top: "30%", size: 2, delay: "1.8s", dur: "6.8s" },
  { left: "18%", top: "48%", size: 2, delay: "2.8s", dur: "8.4s" },
  { left: "54%", top: "68%", size: 3, delay: "0.3s", dur: "7.8s" },
];

export function AuthExperience({
  googleOAuthConfigured: initialGoogleConfigured,
  initialAuthError,
}: AuthExperienceProps) {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [oauthStatus, setOauthStatus] = useState<OAuthStatus>(
    initialGoogleConfigured === true
      ? "configured"
      : initialGoogleConfigured === false
        ? "unconfigured"
        : "checking"
  );
  const [missingOAuthVars, setMissingOAuthVars] = useState<string[]>([]);
  const [bootstrapReady, setBootstrapReady] = useState<boolean>(false);
  const [bootstrapMode, setBootstrapMode] = useState<"fresh" | "replace_seeded_owner" | "disabled">("disabled");
  const [error, setError] = useState<string | null>(initialAuthError || null);
  const [infoPanel, setInfoPanel] = useState<"forgot" | "signup" | null>(null);

  useEffect(() => {
    if (initialGoogleConfigured !== undefined) return;
    let cancelled = false;
    const baseUrl = getApiBaseUrl();
    fetch(`${baseUrl}/api/auth/google/status`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok) {
          if (!cancelled) setOauthStatus("unreachable");
          return;
        }
        const json = await res.json();
        if (!cancelled && json?.data && typeof json.data.configured === "boolean") {
          setOauthStatus(json.data.configured ? "configured" : "unconfigured");
          setMissingOAuthVars(Array.isArray(json.data.missing) ? json.data.missing : []);
          setBootstrapReady(Boolean(json.data.bootstrapReady));
          if (
            json.data.bootstrapMode === "fresh" ||
            json.data.bootstrapMode === "replace_seeded_owner" ||
            json.data.bootstrapMode === "disabled"
          ) {
            setBootstrapMode(json.data.bootstrapMode);
          }
        } else if (!cancelled) {
          setOauthStatus("unreachable");
        }
      })
      .catch(() => {
        if (!cancelled) setOauthStatus("unreachable");
      });

    return () => {
      cancelled = true;
    };
  }, [initialGoogleConfigured]);

  // Subtle pointer-reactive spotlight + parallax offset (no React re-render per frame)
  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const xPct = (e.clientX / window.innerWidth) * 100;
    const yPct = (e.clientY / window.innerHeight) * 100;
    const px = ((e.clientX / window.innerWidth) - 0.5) * 18;
    const py = ((e.clientY / window.innerHeight) - 0.5) * 14;

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      el.style.setProperty("--mx", `${xPct.toFixed(2)}%`);
      el.style.setProperty("--my", `${yPct.toFixed(2)}%`);
      el.style.setProperty("--px", `${px.toFixed(2)}px`);
      el.style.setProperty("--py", `${py.toFixed(2)}px`);
    });
  }, []);

  const handleGoogleSignIn = () => {
    const baseUrl = getApiBaseUrl();
    if (oauthStatus === "checking") {
      return;
    }
    if (oauthStatus === "unreachable") {
      setInfoPanel(null);
      setError(
        `Cannot reach the backend OAuth endpoint (${baseUrl || window.location.origin}/api/auth/google/status). Make sure the backend is running on port 5000 and NEXT_PUBLIC_API_URL is set in .env.`
      );
      return;
    }
    if (oauthStatus === "unconfigured") {
      setInfoPanel(null);
      const missingText =
        missingOAuthVars.length > 0
          ? missingOAuthVars.join(", ")
          : "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL, SESSION_SECRET";
      setError(
        `Google sign-in is not configured on the backend. Missing environment variables in backend/.env: ${missingText}.`
      );
      return;
    }

    setOauthLoading(true);
    setError(null);
    window.location.assign(`${baseUrl}/api/auth/google`);
  };

  const handleForgotPassword = async () => {
    const targetEmail = email.trim();
    if (!targetEmail) {
      setError("Enter your email address above, then click Send reset link.");
      return;
    }
    setForgotBusy(true);
    setError(null);
    setForgotMessage(null);
    try {
      const baseUrl = getApiBaseUrl();
      const res = await fetch(`${baseUrl}/api/auth/password/forgot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "Unable to request password reset.");
        return;
      }
      setForgotMessage(
        json.data?.message ||
          "If an active account exists for that email, a reset request has been recorded."
      );
    } catch {
      setError("Network error while requesting a password reset.");
    } finally {
      setForgotBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError("Please enter both your email address and password.");
      return;
    }

    setLoading(true);
    setError(null);
    setForgotMessage(null);
    setInfoPanel(null);

    try {
      // 1. Authenticate against Backend API (verifies bcrypt hash, sets HttpOnly session + JWT cookies)
      let accessToken = "";
      let backendHandled = false;
      const baseUrl = getApiBaseUrl();
      try {
        const authRes = await fetch(`${baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            email: email.trim(),
            password,
          }),
        });
        backendHandled = true;
        const authData = await authRes.json().catch(() => ({}));
        if (!authRes.ok) {
          setError(authData.message || "Invalid email or password.");
          setLoading(false);
          return;
        }
        if (authData.data?.token) {
          accessToken = authData.data.token;
        }
      } catch {
        // Backend API unreachable; fall back to Next.js server action check
      }

      // 2. Persist verified token and real active organization for API requests
      if (typeof window !== "undefined" && accessToken) {
        localStorage.setItem("flowmetrics_admin_token", accessToken);
        localStorage.setItem("flowmetrics_token", accessToken);
        localStorage.setItem("flowmetrics_admin_email", email.trim());
        try {
          const orgRes = await fetch(`${baseUrl}/api/organizations`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            credentials: "include",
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
                  role: firstOrg.user_role || firstOrg.membership?.roleName || null,
                })
              );
            }
          }
        } catch {
          // ignore
        }
      }

      if (backendHandled && accessToken) {
        router.push("/admin");
        router.refresh();
        return;
      }

      // 3. Fallback server action only when Express API could not be reached
      const formData = new FormData();
      formData.set("email", email.trim());
      formData.set("password", password);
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
      setError(err instanceof Error ? err.message : "Authentication failed.");
      setLoading(false);
    }
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden px-5 py-8 sm:px-8"
      style={
        {
          background:
            "radial-gradient(circle at var(--mx, 28%) var(--my, 38%), rgba(96, 114, 210, 0.14), transparent 36%), radial-gradient(circle at 82% 20%, rgba(133, 79, 108, 0.18), transparent 42%), radial-gradient(circle at 18% 85%, rgba(43, 18, 76, 0.42), transparent 50%), linear-gradient(145deg, #0d0210 0%, #190019 48%, #12041d 100%)",
        } as React.CSSProperties
      }
    >
      {/* Animated Abstract Liquid-Metal SVG Ribbons (non-blocking) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          transform: "translate3d(calc(var(--px, 0px) * -0.45), calc(var(--py, 0px) * -0.45), 0)",
          transition: "transform 0.35s ease-out",
        }}
      >
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full opacity-75"
        >
          <defs>
            <linearGradient id="fmRibbon1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#2B124C" stopOpacity="0.05" />
              <stop offset="35%" stopColor="#522B5B" stopOpacity="0.45" />
              <stop offset="68%" stopColor="#6D7CFF" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#DFB6B2" stopOpacity="0.16" />
            </linearGradient>
            <linearGradient id="fmRibbon2" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#DFB6B2" stopOpacity="0.06" />
              <stop offset="40%" stopColor="#854F6C" stopOpacity="0.34" />
              <stop offset="72%" stopColor="#2B124C" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#6D7CFF" stopOpacity="0.12" />
            </linearGradient>
          </defs>

          <g className="fm-ribbon-a">
            <path
              d="M-120,640 C220,420 420,760 760,500 C1080,260 1240,480 1560,220"
              fill="none"
              stroke="url(#fmRibbon1)"
              strokeWidth="44"
              strokeLinecap="round"
            />
            <path
              d="M-120,640 C220,420 420,760 760,500 C1080,260 1240,480 1560,220"
              fill="none"
              stroke="rgba(255,233,223,0.16)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>

          <g className="fm-ribbon-b">
            <path
              d="M-80,210 C280,410 520,120 880,340 C1180,520 1320,300 1580,560"
              fill="none"
              stroke="url(#fmRibbon2)"
              strokeWidth="36"
              strokeLinecap="round"
            />
            <path
              d="M-80,210 C280,410 520,120 880,340 C1180,520 1320,300 1580,560"
              fill="none"
              stroke="rgba(164,180,255,0.14)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>
        </svg>

        {/* Soft glowing micro-particles */}
        {PARTICLES.map((p, i) => (
          <span
            key={i}
            className="fm-auth-particle absolute rounded-full"
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              background: i % 2 === 0 ? "#FBE4D8" : "#9AA8FF",
              boxShadow:
                i % 2 === 0
                  ? "0 0 10px rgba(251,228,216,0.55)"
                  : "0 0 10px rgba(154,168,255,0.55)",
              animationDelay: p.delay,
              animationDuration: p.dur,
            }}
          />
        ))}
      </div>

      {/* Main Split Layout */}
      <main className="relative z-10 grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14">
        {/* Left: Minimal Flowmetrics Branding & Animated AI Orb */}
        <section className="fm-auth-enter flex flex-col items-center text-center lg:items-start lg:text-left">
          {/* Wordmark */}
          <div className="inline-flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-[#FFE9DF]">
            <span className="logo-mark" aria-hidden="true" />
            <span>Flowmetrics</span>
          </div>

          {/* Playful Subtle Animated AI Orb */}
          <div
            aria-hidden="true"
            className="relative mt-6 mb-5 flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28 lg:mt-8 lg:mb-7"
            style={{
              transform: "translate3d(calc(var(--px, 0px) * 0.4), calc(var(--py, 0px) * 0.4), 0)",
              transition: "transform 0.25s ease-out",
            }}
          >
            {/* Outer orbital ring */}
            <div className="fm-orb-ring absolute inset-0 rounded-full border border-[#DFB6B2]/20">
              <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[#9AA8FF] shadow-[0_0_12px_rgba(154,168,255,0.9)]" />
            </div>
            {/* Inner orbital ring */}
            <div className="fm-orb-ring-reverse absolute inset-3 rounded-full border border-[#854F6C]/35">
              <span className="absolute -right-1 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#FBE4D8] shadow-[0_0_10px_rgba(251,228,216,0.9)]" />
            </div>
            {/* Soft glowing core */}
            <div
              className="fm-orb-core h-11 w-11 rounded-full sm:h-12 sm:w-12"
              style={{
                background:
                  "radial-gradient(circle at 35% 30%, #FFE9DF 0%, #DFB6B2 24%, #854F6C 58%, #2B124C 100%)",
                boxShadow:
                  "0 0 36px rgba(133, 79, 108, 0.48), 0 0 60px rgba(109, 124, 255, 0.22)",
              }}
            />
          </div>

          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#FFE9DF] sm:text-4xl lg:text-[44px] lg:leading-[1.1]">
            Your AI Workspace
          </h1>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#DFB6B2]/85 sm:text-base">
            Turn operational chaos into clarity.
          </p>

        </section>

        {/* Right: Glass Authentication Card */}
        <section
          aria-label="Sign in"
          className="fm-auth-enter-delay mx-auto w-full max-w-[416px] rounded-2xl border border-[#DFB6B2]/18 bg-[#1B0823]/72 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-8"
        >
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight text-[#FFE9DF]">
              Welcome back
            </h2>
            <p className="mt-1 text-xs text-[#DFB6B2]/75">
              Sign in to access your Flowmetrics workspace.
            </p>
          </div>

          {/* One-time Fresh Owner Setup Banner (shown only when eligible and configured) */}
          {oauthStatus === "configured" && bootstrapReady && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-[#DFB6B2]/25 bg-[#2B124C]/55 px-3.5 py-2.5 text-xs leading-relaxed text-[#FBE4D8]"
            >
              <span className="font-semibold text-[#FFE9DF]">Fresh Owner setup ready.</span>{" "}
              {bootstrapMode === "replace_seeded_owner"
                ? "Sign in with the Google account set in BOOTSTRAP_OWNER_EMAIL to take ownership of the existing workspace and deactivate the legacy seeded admin account."
                : "Sign in with the Google account set in BOOTSTRAP_OWNER_EMAIL to initialize your organization and Owner account."}
            </div>
          )}

          {/* Google OAuth Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={oauthLoading || loading || oauthStatus === "checking"}
            aria-disabled={oauthStatus !== "configured"}
            className={`mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
              oauthStatus === "configured"
                ? "border-[#DFB6B2]/25 bg-[#2B124C]/55 text-[#FFE9DF] hover:border-[#DFB6B2]/45 hover:bg-[#2B124C]/80"
                : "border-[#DFB6B2]/14 bg-[#190019]/40 text-[#DFB6B2]/65 hover:border-[#DFB6B2]/25"
            }`}
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.3-2.04 3.01l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.18-2.09H12z"
              />
              <path
                fill="#34A853"
                d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A9.99 9.99 0 0 0 12 22z"
              />
              <path
                fill="#4A90E2"
                d="M6.3 13.75A6 6 0 0 1 5.99 12c0-.61.11-1.2.31-1.75V7.61H2.89A9.99 9.99 0 0 0 2 12c0 1.61.39 3.14 1.07 4.39l3.23-2.64z"
              />
              <path
                fill="#FBBC05"
                d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.01 14.74 2 12 2A9.99 9.99 0 0 0 2.89 7.61l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2z"
              />
            </svg>
            <span>
              {oauthLoading
                ? "Connecting to Google…"
                : oauthStatus === "checking"
                  ? "Checking Google sign-in…"
                  : oauthStatus === "configured"
                    ? "Continue with Google"
                    : oauthStatus === "unreachable"
                      ? "Continue with Google (backend unreachable)"
                      : "Continue with Google (not configured)"}
            </span>
          </button>

          {/* Divider */}
          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-[#DFB6B2]/15" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#DFB6B2]/55">
              or continue with email
            </span>
            <span className="h-px flex-1 bg-[#DFB6B2]/15" />
          </div>

          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#FBE4D8]">
                Email address
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[#DFB6B2]/55">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="M3 7l9 6 9-6" />
                  </svg>
                </span>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="fm-auth-input w-full py-2.5 pr-3.5 pl-10 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-medium text-[#FBE4D8]">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoPanel((prev) => (prev === "forgot" ? null : "forgot"));
                  }}
                  className="text-[11px] font-medium text-[#DFB6B2]/75 transition-colors hover:text-[#FFE9DF] cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[#DFB6B2]/55">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="5" y="11" width="14" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                </span>
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="fm-auth-input w-full py-2.5 pr-10 pl-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-2.5 flex items-center px-1 text-[#DFB6B2]/60 transition-transform duration-150 hover:text-[#FFE9DF] active:scale-95 cursor-pointer"
                >
                  {showPassword ? (
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-6.5 0-10-8-10-8a19.7 19.7 0 0 1 5.06-6.94M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 8 10 8a19.8 19.8 0 0 1-3.17 4.46" />
                      <path d="M1 1l22 22" />
                    </svg>
                  ) : (
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#ee7d97]/35 bg-[#9b233f]/25 px-3.5 py-2.5 text-xs text-[#FFE9DF]"
              >
                {error}
              </div>
            )}

            {infoPanel === "forgot" && (
              <div
                role="status"
                className="space-y-2.5 rounded-xl border border-[#DFB6B2]/20 bg-[#2B124C]/45 px-3.5 py-3 text-xs leading-relaxed text-[#FBE4D8]/90"
              >
                <p>
                  Enter your email address above to request a single-use password reset link. If you signed up with Google, you can also sign in with Google and set a password under <span className="font-medium text-[#FFE9DF]">Settings</span>.
                </p>
                <button
                  type="button"
                  disabled={forgotBusy}
                  onClick={handleForgotPassword}
                  className="inline-flex h-8 items-center justify-center rounded-lg border border-[#DFB6B2]/30 bg-[#522B5B]/70 px-3 text-[11px] font-semibold text-[#FFE9DF] hover:bg-[#522B5B] disabled:opacity-60 cursor-pointer"
                >
                  {forgotBusy ? "Sending…" : "Send reset link"}
                </button>
                {forgotMessage && (
                  <p className="text-[11px] text-[#FFE9DF]">{forgotMessage}</p>
                )}
              </div>
            )}

            {infoPanel === "signup" && (
              <div
                role="status"
                className="rounded-xl border border-[#DFB6B2]/20 bg-[#2B124C]/45 px-3.5 py-2.5 text-xs leading-relaxed text-[#FBE4D8]/90"
              >
                {bootstrapReady && bootstrapMode === "replace_seeded_owner" ? (
                  <>
                    <span className="font-medium text-[#FFE9DF]">Fresh Owner setup is ready.</span>{" "}
                    Click <span className="font-medium text-[#FFE9DF]">Continue with Google</span> using the email configured in{" "}
                    <code className="font-mono text-[11px] text-[#FFE9DF]">BOOTSTRAP_OWNER_EMAIL</code>{" "}
                    in <code className="font-mono text-[11px] text-[#FFE9DF]">backend/.env</code> to claim ownership of the existing workspace and deactivate the legacy seeded admin account.
                  </>
                ) : bootstrapReady ? (
                  <>
                    <span className="font-medium text-[#FFE9DF]">Initial setup is ready.</span>{" "}
                    Click <span className="font-medium text-[#FFE9DF]">Continue with Google</span> using the email configured in{" "}
                    <code className="font-mono text-[11px] text-[#FFE9DF]">BOOTSTRAP_OWNER_EMAIL</code>{" "}
                    to create the first organization and Owner account. This one-time setup disables automatically once complete.
                  </>
                ) : bootstrapMode === "replace_seeded_owner" ? (
                  <>
                    <span className="font-medium text-[#FFE9DF]">Fresh Owner setup not yet authorized.</span>{" "}
                    Set <code className="font-mono text-[11px] text-[#FFE9DF]">BOOTSTRAP_OWNER_EMAIL</code> in{" "}
                    <code className="font-mono text-[11px] text-[#FFE9DF]">backend/.env</code> to your Google email and restart the backend, then click{" "}
                    <span className="font-medium text-[#FFE9DF]">Continue with Google</span>.
                  </>
                ) : (
                  <>
                    <span className="font-medium text-[#FFE9DF]">Invitation required.</span>{" "}
                    This Flowmetrics workspace is already initialized. Ask an organization Owner to invite your email under{" "}
                    <span className="font-medium text-[#FFE9DF]">Settings &rarr; Members &amp; Roles</span>, then click{" "}
                    <span className="font-medium text-[#FFE9DF]">Continue with Google</span>.
                  </>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || oauthLoading}
              aria-busy={loading || undefined}
              className="fm-auth-submit mt-1 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              {loading && (
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-[#FFE9DF] border-t-transparent"
                  aria-hidden="true"
                />
              )}
              <span>{loading ? "Signing in…" : "Sign In"}</span>
            </button>
          </form>

          {/* Footer Account Provisioning Link */}
          <div className="mt-6 space-y-1.5 text-center text-xs text-[#DFB6B2]/70">
            <p>
              Don&apos;t have an account?{" "}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoPanel((prev) => (prev === "signup" ? null : "signup"));
                }}
                className="font-medium text-[#FFE9DF] underline-offset-4 hover:underline cursor-pointer"
              >
                Create Account
              </button>
            </p>
            <p className="text-[11px] text-[#DFB6B2]/55">
              Already use Google? Sign in with Google, then set a password under Settings.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
