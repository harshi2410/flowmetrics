import { query } from "../../db/pool.js";
import type {
  DriftCandidate,
  DriftFindingRow,
  DriftStatus,
  ProjectSnapshot,
  TaskSnapshot,
} from "./drift.types.js";
import type {
  CommitmentRow,
  ContextRecordRow,
  ContextRelationshipRow,
} from "../context/context.types.js";

export class DriftRepository {
  async loadEvaluationSnapshot(orgId: string) {
    const [commitmentsRes, projectsRes, tasksRes, recordsRes, relsRes, sourcesRes] =
      await Promise.all([
        query<CommitmentRow>(
          `SELECT * FROM commitments WHERE organization_id = $1 AND status = 'confirmed'`,
          [orgId]
        ),
        query<ProjectSnapshot>(
          `SELECT id, key, name, status, health, health_reason FROM projects WHERE organization_id = $1`,
          [orgId]
        ),
        query<TaskSnapshot>(
          `SELECT id, project_id, task_number, title, status, priority, due_date::text FROM tasks WHERE organization_id = $1`,
          [orgId]
        ),
        query<ContextRecordRow>(
          `SELECT * FROM context_records WHERE organization_id = $1 AND status != 'deleted'`,
          [orgId]
        ),
        query<ContextRelationshipRow>(
          `SELECT * FROM context_relationships WHERE organization_id = $1`,
          [orgId]
        ),
        query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM context_sources
           WHERE organization_id = $1
             AND source_type IN ('github', 'gmail', 'teams')
             AND status = 'connected'`,
          [orgId]
        ),
      ]);

    return {
      commitments: commitmentsRes.rows,
      projects: projectsRes.rows,
      tasks: tasksRes.rows,
      records: recordsRes.rows,
      relationships: relsRes.rows,
      hasConnectedEvidenceSource: Number(sourcesRes.rows[0]?.count || 0) > 0,
    };
  }

  async upsertFinding(
    orgId: string,
    candidate: DriftCandidate
  ): Promise<{ row: DriftFindingRow; isNew: boolean }> {
    const existing = await query<{ id: string; status: DriftStatus }>(
      `SELECT id, status FROM drift_findings WHERE organization_id = $1 AND dedupe_key = $2 LIMIT 1`,
      [orgId, candidate.dedupeKey]
    );

    const res = await query<DriftFindingRow>(
      `INSERT INTO drift_findings (
         organization_id, dedupe_key, finding_type, classification, severity,
         title, explanation, expected_state, observed_state,
         related_entities, evidence_refs, confidence, status, detected_at, last_seen_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12,'open',NOW(),NOW())
       ON CONFLICT (organization_id, dedupe_key) DO UPDATE SET
         finding_type = EXCLUDED.finding_type,
         classification = EXCLUDED.classification,
         severity = EXCLUDED.severity,
         title = EXCLUDED.title,
         explanation = EXCLUDED.explanation,
         expected_state = EXCLUDED.expected_state,
         observed_state = EXCLUDED.observed_state,
         related_entities = EXCLUDED.related_entities,
         evidence_refs = EXCLUDED.evidence_refs,
         confidence = EXCLUDED.confidence,
         status = CASE
           WHEN drift_findings.status = 'dismissed' THEN 'dismissed'
           WHEN drift_findings.status = 'resolved' THEN 'open'
           ELSE drift_findings.status
         END,
         last_seen_at = NOW(),
         updated_at = NOW()
       RETURNING *`,
      [
        orgId,
        candidate.dedupeKey,
        candidate.findingType,
        candidate.classification,
        candidate.severity,
        candidate.title.slice(0, 300),
        candidate.explanation,
        JSON.stringify(candidate.expectedState),
        JSON.stringify(candidate.observedState),
        JSON.stringify(candidate.relatedEntities),
        JSON.stringify(candidate.evidenceRefs),
        candidate.confidence,
      ]
    );

    return {
      row: res.rows[0]!,
      isNew: existing.rowCount === 0,
    };
  }

  async resolveAbsentFindings(orgId: string, activeDedupeKeys: string[]): Promise<number> {
    if (activeDedupeKeys.length === 0) {
      const res = await query(
        `UPDATE drift_findings
         SET classification = 'resolved_drift',
             status = 'resolved',
             resolution_notes = COALESCE(resolution_notes, 'Condition no longer detected during latest drift scan.'),
             resolved_at = NOW(),
             updated_at = NOW()
         WHERE organization_id = $1
           AND status IN ('open', 'acknowledged', 'investigating')`,
        [orgId]
      );
      return res.rowCount || 0;
    }

    const res = await query(
      `UPDATE drift_findings
       SET classification = 'resolved_drift',
           status = 'resolved',
           resolution_notes = COALESCE(resolution_notes, 'Condition no longer detected during latest drift scan.'),
           resolved_at = NOW(),
           updated_at = NOW()
       WHERE organization_id = $1
         AND status IN ('open', 'acknowledged', 'investigating')
         AND NOT (dedupe_key = ANY($2::text[]))`,
      [orgId, activeDedupeKeys]
    );
    return res.rowCount || 0;
  }

  async listFindings(
    orgId: string,
    filters: {
      status?: string;
      classification?: string;
      severity?: string;
      findingType?: string;
      limit: number;
      offset: number;
    }
  ): Promise<{ items: DriftFindingRow[]; total: number }> {
    const clauses = ["organization_id = $1"];
    const params: unknown[] = [orgId];

    if (filters.status) {
      params.push(filters.status);
      clauses.push(`status = $${params.length}`);
    }
    if (filters.classification) {
      params.push(filters.classification);
      clauses.push(`classification = $${params.length}`);
    }
    if (filters.severity) {
      params.push(filters.severity);
      clauses.push(`severity = $${params.length}`);
    }
    if (filters.findingType) {
      params.push(filters.findingType);
      clauses.push(`finding_type = $${params.length}`);
    }

    const where = clauses.join(" AND ");
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM drift_findings WHERE ${where}`,
      params
    );

    const listParams = [...params, filters.limit, filters.offset];
    const itemsRes = await query<DriftFindingRow>(
      `SELECT * FROM drift_findings
       WHERE ${where}
       ORDER BY
         CASE status WHEN 'open' THEN 1 WHEN 'investigating' THEN 2 WHEN 'acknowledged' THEN 3 WHEN 'resolved' THEN 4 ELSE 5 END,
         CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
         last_seen_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: itemsRes.rows,
      total: Number(countRes.rows[0]?.count || 0),
    };
  }

  async getFindingById(orgId: string, id: string): Promise<DriftFindingRow | null> {
    const res = await query<DriftFindingRow>(
      `SELECT * FROM drift_findings WHERE organization_id = $1 AND id = $2 LIMIT 1`,
      [orgId, id]
    );
    return res.rows[0] || null;
  }

  async updateFindingStatus(
    orgId: string,
    id: string,
    patch: {
      status: DriftStatus;
      resolutionNotes?: string | null;
      resolvedBy?: string | null;
    }
  ): Promise<DriftFindingRow | null> {
    const isResolved = patch.status === "resolved";
    const res = await query<DriftFindingRow>(
      `UPDATE drift_findings
       SET status = $3,
           classification = CASE WHEN $3 = 'resolved' THEN 'resolved_drift' ELSE classification END,
           resolution_notes = COALESCE($4, resolution_notes),
           resolved_by = CASE WHEN $5::boolean THEN $6 ELSE resolved_by END,
           resolved_at = CASE WHEN $5::boolean THEN NOW() ELSE resolved_at END,
           updated_at = NOW()
       WHERE organization_id = $1 AND id = $2
       RETURNING *`,
      [
        orgId,
        id,
        patch.status,
        patch.resolutionNotes ?? null,
        isResolved,
        isResolved ? patch.resolvedBy || null : null,
      ]
    );
    return res.rows[0] || null;
  }
}

export const driftRepository = new DriftRepository();
