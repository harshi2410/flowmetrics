import { getRecentEvents } from "@/lib/services/analytics.service";

const fallbackEvents = [
  { name: "Decision linked", meta: "Onboarding · Jira task", tone: "signal" as const },
  { name: "Context refreshed", meta: "GitHub · 2 minutes ago", tone: "muted" as const },
  { name: "Commitment at risk", meta: "Release review · Needs attention", tone: "warning" as const },
  { name: "Investigation ready", meta: "Checkout flow · 3 sources", tone: "signal" as const },
  { name: "Agent completed", meta: "Evidence report · Verified", tone: "muted" as const },
];

export async function Hero() {
  let events = fallbackEvents;
  try {
    const liveEvents = await getRecentEvents(5);
    if (liveEvents && liveEvents.length > 0) events = liveEvents;
  } catch {
    // Graceful fallback if database is loading
  }

  return (
    <section className="relative isolate overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_78%_12%,rgba(133,79,108,0.14),transparent_38%),radial-gradient(ellipse_at_12%_70%,rgba(223,182,178,0.16),transparent_36%)]" />
      <div className="mx-auto grid max-w-7xl gap-12 px-5 pb-20 pt-16 sm:px-8 sm:pb-28 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
        <div>
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-dusty/20 bg-surface px-3.5 py-1.5 text-xs font-medium text-dusty shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-dusty" />
            Operational intelligence, with context
          </div>
          <h1 className="max-w-2xl font-display text-4xl font-semibold leading-[1.08] tracking-[-0.04em] text-text sm:text-5xl lg:text-6xl">
            Know what&apos;s happening.
            <span className="mt-2 block bg-gradient-to-r from-[#522B5B] via-[#854F6C] to-[#B77F91] bg-clip-text text-transparent">
              Know what needs to happen next.
            </span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
            Flowmetrics connects decisions, conversations, and live work to surface operational gaps,
            investigate what changed, and help your team move forward with confidence.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <a href="/admin" className="flow-button inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold">
              Explore workspace <span aria-hidden="true">→</span>
            </a>
            <a href="#product" className="inline-flex items-center justify-center rounded-xl border border-line bg-surface px-5 py-3 text-sm font-semibold text-text transition hover:border-dusty/40 hover:bg-surface-2">
              See how it works
            </a>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
            <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-success" /> Evidence-backed intelligence</span>
            <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-dusty" /> Human-controlled AI execution</span>
          </div>
        </div>
        <div className="relative">
          <div className="absolute -inset-5 -z-10 rounded-[2rem] bg-gradient-to-br from-[#DFB6B2]/35 via-[#854F6C]/10 to-[#2B124C]/15 blur-2xl" />
          <div className="flow-card overflow-hidden">
            <div className="flow-gradient flex items-center justify-between px-5 py-4 sm:px-6">
              <div><p className="text-sm font-semibold">Operational pulse</p><p className="mt-0.5 text-xs text-[#FFE9DF]/70">Connected context · Live activity</p></div>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] text-[#FFE9DF]"><span className="h-1.5 w-1.5 rounded-full bg-[#DFB6B2]" /> Monitoring</span>
            </div>
            <div className="grid grid-cols-3 gap-3 border-b border-line bg-surface-2/45 p-4 sm:p-5">
              <div className="rounded-xl bg-surface p-3"><p className="text-[11px] text-muted">Context sources</p><p className="mt-1 text-2xl font-semibold tracking-tight text-text">08</p><p className="text-[10px] text-success">Connected</p></div>
              <div className="rounded-xl bg-surface p-3"><p className="text-[11px] text-muted">Open findings</p><p className="mt-1 text-2xl font-semibold tracking-tight text-text">03</p><p className="text-[10px] text-warning">1 high priority</p></div>
              <div className="rounded-xl bg-surface p-3"><p className="text-[11px] text-muted">Agent tasks</p><p className="mt-1 text-2xl font-semibold tracking-tight text-text">12</p><p className="text-[10px] text-dusty">2 in progress</p></div>
            </div>
            <div className="px-5 pb-2 pt-4 sm:px-6"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-text">Recent intelligence</p><span className="text-[11px] text-muted">Activity stream</span></div></div>
            <div className="divide-y divide-line/70 px-5 pb-2 sm:px-6">
              {events.map((event, i) => (
                <div key={i} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${event.tone === "warning" ? "bg-warning/10 text-warning" : event.tone === "signal" ? "bg-dusty/10 text-dusty" : "bg-surface-2 text-muted"}`}>{event.tone === "warning" ? "!" : event.tone === "signal" ? "↗" : "•"}</span>
                    <div className="min-w-0"><p className="truncate text-xs font-medium text-text">{event.name.replaceAll("_", " ")}</p><p className="truncate text-[11px] text-muted">{event.meta}</p></div>
                  </div>
                  <span className="shrink-0 text-[10px] text-muted">{i === 0 ? "Now" : `${i * 4}m`}</span>
                </div>
              ))}
            </div>
            <div className="flow-soft-gradient flex items-center justify-between border-t border-line px-5 py-3.5 sm:px-6"><span className="text-[11px] font-medium text-[#522B5B]">Context → Insight → Action → Verification</span><span className="text-sm text-[#522B5B]">✦</span></div>
          </div>
          <p className="mt-3 text-center text-[10px] text-muted">Illustrative workspace preview · Live data appears when connected</p>
        </div>
      </div>
    </section>
  );
}
