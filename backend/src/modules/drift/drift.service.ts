import { query } from "../../db/pool.js";
import { auditRepository } from "../audit/audit.repository.js";
import { evaluateDriftRules } from "./drift.engine.js";
import { driftRepository } from "./drift.repository.js";
import type { DriftFindingRow, DriftStatus } from "./drift.types.js";

export interface InvestigationBundle {
  finding: DriftFindingRow;
  preliminaryExplanation: string;
  suggestedNextSteps: string[];
  evidenceBundle: {
    contextRecords: Array<Record<string, unknown>>;
    linkedCommitments: Array<Record<string, unknown>>;
    previousDecisions: Array<Record<string, unknown>>;
    projects: Array<Record<string, unknown>>;
    tasks: Array<Record<string, unknown>>;
    operationalSignals: Array<Record<string, unknown>>;
  };
  autonomousExecutionAllowed: false;
  generatedAt: string;
}

export class DriftService {
  async runDetection(orgId: string, actor: { id?: string; email: string }) {
    const snapshot = await driftRepository.loadEvaluationSnapshot(orgId);
    const candidates = evaluateDriftRules(snapshot, new Date());

    let created = 0;
    let updated = 0;
    const activeKeys: string[] = [];

    for (const candidate of candidates) {
      activeKeys.push(candidate.dedupeKey);
      const { isNew } = await driftRepository.upsertFinding(orgId, candidate);
      if (isNew) created++;
      else updated++;
    }

    const autoResolved = await driftRepository.resolveAbsentFindings(orgId, activeKeys);

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "drift.detection_executed",
      resourceType: "drift_scan",
      metadata: {
        commitmentsEvaluated: snapshot.commitments.length,
        findingsDetected: candidates.length,
        created,
        updated,
        autoResolved,
      },
    });

    return {
      commitmentsEvaluated: snapshot.commitments.length,
      findingsDetected: candidates.length,
      created,
      updated,
      autoResolved,
      hasConnectedEvidenceSource: snapshot.hasConnectedEvidenceSource,
      ranAt: new Date().toISOString(),
    };
  }

  async transitionStatus(
    orgId: string,
    id: string,
    status: DriftStatus,
    resolutionNotes: string | null | undefined,
    actor: { id?: string; email: string }
  ) {
    const existing = await driftRepository.getFindingById(orgId, id);
    if (!existing) {
      throw Object.assign(new Error("Drift finding not found."), { statusCode: 404 });
    }

    const updated = await driftRepository.updateFindingStatus(orgId, id, {
      status,
      resolutionNotes: resolutionNotes ?? null,
      resolvedBy: actor.id || null,
    });

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: `drift.finding_${status}`,
      resourceType: "drift_finding",
      resourceId: id,
      metadata: { previousStatus: existing.status, nextStatus: status },
    });

    return updated;
  }

  /**
   * Investigation foundation: gathers a structured read-only evidence bundle for a finding.
   * Deliberately sets autonomousExecutionAllowed = false until Hermes execution gates are added.
   */
  async buildInvestigationBundle(
    orgId: string,
    findingId: string,
    actor: { id?: string; email: string }
  ): Promise<InvestigationBundle> {
    const finding = await driftRepository.getFindingById(orgId, findingId);
    if (!finding) {
      throw Object.assign(new Error("Drift finding not found."), { statusCode: 404 });
    }

    const entities = Array.isArray(finding.related_entities) ? finding.related_entities : [];
    const projectIds = entities.filter((e) => e.type === "project").map((e) => e.id);
    const taskIds = entities.filter((e) => e.type === "task").map((e) => e.id);
    const commitmentIds = entities
      .filter((e) => e.type === "commitment" || e.type === "decision" || e.type === "requirement")
      .map((e) => e.id);
    const evidenceRecordIds = (Array.isArray(finding.evidence_refs) ? finding.evidence_refs : [])
      .map((r) => r.recordId)
      .filter((id): id is string => Boolean(id));

    const [
      contextRecordsRes,
      commitmentsRes,
      decisionsRes,
      projectsRes,
      tasksRes,
      ticketsRes,
    ] = await Promise.all([
      evidenceRecordIds.length > 0
        ? query<Record<string, unknown>>(
            `SELECT id, source_system, record_type, title, content, source_url, status, synced_at
             FROM context_records
             WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
            [orgId, evidenceRecordIds]
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      commitmentIds.length > 0
        ? query<Record<string, unknown>>(
            `SELECT id, kind, title, expected_outcome, owner_label, deadline, status, evidence_excerpt, source_reference
             FROM commitments
             WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
            [orgId, commitmentIds]
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      query<Record<string, unknown>>(
        `SELECT id, title, expected_outcome, status, source_reference, updated_at
         FROM commitments
         WHERE organization_id = $1 AND kind = 'decision' AND status = 'confirmed'
         ORDER BY updated_at DESC
         LIMIT 5`,
        [orgId]
      ),
      projectIds.length > 0
        ? query<Record<string, unknown>>(
            `SELECT id, key, name, status, health, health_reason, target_date
             FROM projects
             WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
            [orgId, projectIds]
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      taskIds.length > 0
        ? query<Record<string, unknown>>(
            `SELECT id, task_number, title, status, priority, due_date, updated_at
             FROM tasks
             WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
            [orgId, taskIds]
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      query<Record<string, unknown>>(
        `SELECT id, ticket_number, subject, priority, status, sla_due_at
         FROM support_tickets
         WHERE organization_id = $1 AND status NOT IN ('resolved', 'closed')
         ORDER BY CASE priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 ELSE 3 END, created_at DESC
         LIMIT 5`,
        [orgId]
      ),
    ]);

    const suggestedNextSteps = buildSuggestedNextSteps(finding.finding_type);

    // Mark finding as investigating without triggering autonomous mutations
    if (finding.status === "open" || finding.status === "acknowledged") {
      await driftRepository.updateFindingStatus(orgId, findingId, {
        status: "investigating",
      });
    }

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "drift.investigation_prepared",
      resourceType: "drift_finding",
      resourceId: findingId,
      metadata: {
        contextRecords: contextRecordsRes.rows.length,
        tasks: tasksRes.rows.length,
        openTickets: ticketsRes.rows.length,
      },
    });

    return {
      finding: {
        ...finding,
        status:
          finding.status === "open" || finding.status === "acknowledged"
            ? "investigating"
            : finding.status,
      },
      preliminaryExplanation: `${finding.explanation} Evidence bundle assembled with ${contextRecordsRes.rows.length} source record(s), ${commitmentsRes.rows.length} linked commitment(s), ${tasksRes.rows.length} task(s), and ${ticketsRes.rows.length} active incident signal(s).`,
      suggestedNextSteps,
      evidenceBundle: {
        contextRecords: contextRecordsRes.rows,
        linkedCommitments: commitmentsRes.rows,
        previousDecisions: decisionsRes.rows,
        projects: projectsRes.rows,
        tasks: tasksRes.rows,
        operationalSignals: ticketsRes.rows,
      },
      autonomousExecutionAllowed: false,
      generatedAt: new Date().toISOString(),
    };
  }
}

function buildSuggestedNextSteps(findingType: DriftFindingRow["finding_type"]): string[] {
  switch (findingType) {
    case "commitment_untracked":
      return [
        "Link an existing execution task in Projects & Work or create one for this commitment.",
        "Confirm an explicit owner if ownership is currently unassigned.",
        "Re-run drift detection to verify the commitment is tracked.",
      ];
    case "commitment_overdue":
      return [
        "Check blockers on incomplete linked tasks and confirm revised delivery date.",
        "Communicate updated expectations to stakeholders linked in source notes.",
        "Resolve the finding only after tasks complete or deadline is renegotiated.",
      ];
    case "requirement_missing_evidence":
      return [
        "Attach a PR, commit, or documentation record via an `evidences` relationship.",
        "Verify whether an external source (e.g., GitHub) is configured and synced.",
      ];
    case "blocked_active_commitment":
      return [
        "Review the blocking task or project health reason with the owning team.",
        "Evaluate whether related open incidents are contributing to the block.",
      ];
    case "source_conflicts_decision":
      return [
        "Inspect the conflicting source record side-by-side with the confirmed decision.",
        "Either supersede the old decision or document why the new source does not apply.",
      ];
    case "completed_task_missing_evidence":
      return [
        "Attach verification evidence (PR merge, test run, or updated runbook) to the task.",
        "Confirm with the task owner that acceptance criteria were satisfied.",
      ];
  }
}

export const driftService = new DriftService();
