import { DriftCenter } from "@/components/admin/DriftCenter";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Drift Center — Flowmetrics",
  description: "Detect, inspect, investigate, and resolve operational drift between expected and observed state.",
};

export default function DriftCenterPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-link">
          Operational Intelligence
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Drift Center
        </h1>
        <p className="text-sm text-muted">
          Explainable discrepancies between confirmed commitments, decisions, requirements, and observed execution state.
        </p>
      </div>

      <DriftCenter />
    </div>
  );
}
