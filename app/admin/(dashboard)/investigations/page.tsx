import { InvestigationsConsole } from "@/components/admin/InvestigationsConsole";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Investigations — Flowmetrics",
  description: "Evidence-backed investigation reports generated from real workspace records.",
};

export default function InvestigationsPage() {
  return (
    <div className="space-y-5">
      <div className="border-b border-line pb-4">
        <h1 className="font-display text-xl font-semibold tracking-tight text-text">
          Investigations
        </h1>
        <p className="mt-1 text-[13px] text-muted">
          Structured evidence bundles assembled from tasks, commitments, context records, and incidents.
        </p>
      </div>

      <InvestigationsConsole />
    </div>
  );
}
