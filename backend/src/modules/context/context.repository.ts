import { query } from "../../db/pool.js";
import {
  computeContentHash,
  type CommitmentKind,
  type CommitmentRow,
  type CommitmentStatus,
  type ContextRecordRow,
  type ContextRelationshipRow,
  type ContextSourceRow,
  type ContextSourceStatus,
  type ContextSourceType,
  type NormalizedRecordInput,
  type RelationType,
} from "./context.types.js";

export class ContextRepository {
  // ---------------- Sources ----------------
  async listSources(orgId: string): Promise<ContextSourceRow[]> {
    const res = await query<ContextSourceRow>(
      `SELECT * FROM context_sources WHERE organization_id = $1 ORDER BY created_at DESC`,
      [orgId]
    );
    return res.rows;
  }

  async getSourceById(orgId: string, sourceId: string): Promise<ContextSourceRow | null> {
    const res = await query<ContextSourceRow>(
      `SELECT * FROM context_sources WHERE organization_id = $1 AND id = $2 LIMIT 1`,
      [orgId, sourceId]
    );
    return res.rows[0] || null;
  }

  async upsertSource(input: {
    orgId: string;
    sourceType: ContextSourceType;
    name: string;
    externalRef?: string | null;
    status?: ContextSourceStatus;
    config?: Record<string, unknown>;
    createdBy?: string | null;
  }): Promise<ContextSourceRow> {
    const res = await query<ContextSourceRow>(
      `INSERT INTO context_sources (organization_id, source_type, name, external_ref, status, config, created_by)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       ON CONFLICT (organization_id, source_type, name) DO UPDATE SET
         external_ref = COALESCE(EXCLUDED.external_ref, context_sources.external_ref),
         config = EXCLUDED.config,
         updated_at = NOW()
       RETURNING *`,
      [
        input.orgId,
        input.sourceType,
        input.name,
        input.externalRef || null,
        input.status || "disconnected",
        JSON.stringify(input.config || {}),
        input.createdBy || null,
      ]
    );
    return res.rows[0]!;
  }

  async updateSourceState(
    orgId: string,
    sourceId: string,
    patch: {
      status?: ContextSourceStatus;
      cursorState?: Record<string, unknown>;
      lastSyncedAt?: Date | null;
      lastError?: string | null;
    }
  ): Promise<ContextSourceRow | null> {
    const res = await query<ContextSourceRow>(
      `UPDATE context_sources
       SET status = COALESCE($3, status),
           cursor_state = COALESCE($4::jsonb, cursor_state),
           last_synced_at = CASE WHEN $5::boolean THEN $6 ELSE last_synced_at END,
           last_error = $7,
           updated_at = NOW()
       WHERE organization_id = $1 AND id = $2
       RETURNING *`,
      [
        orgId,
        sourceId,
        patch.status || null,
        patch.cursorState ? JSON.stringify(patch.cursorState) : null,
        patch.lastSyncedAt !== undefined,
        patch.lastSyncedAt || null,
        patch.lastError !== undefined ? patch.lastError : null,
      ]
    );
    return res.rows[0] || null;
  }

  async revokeSourceRecords(orgId: string, sourceId: string): Promise<number> {
    const res = await query(
      `UPDATE context_records
       SET status = 'revoked', updated_at = NOW()
       WHERE organization_id = $1 AND source_id = $2 AND status != 'revoked'`,
      [orgId, sourceId]
    );
    return res.rowCount || 0;
  }

  // ---------------- Records ----------------
  async upsertRecord(
    orgId: string,
    sourceId: string,
    input: NormalizedRecordInput
  ): Promise<{ row: ContextRecordRow; outcome: "inserted" | "updated" | "unchanged" }> {
    const contentHash = computeContentHash({
      title: input.title,
      content: input.content,
      status: input.status,
    });

    const existing = await query<{ id: string; content_hash: string; status: string }>(
      `SELECT id, content_hash, status
       FROM context_records
       WHERE organization_id = $1 AND source_system = $2 AND external_id = $3
       LIMIT 1`,
      [orgId, input.sourceSystem, input.externalId]
    );

    if (existing.rows[0] && existing.rows[0].content_hash === contentHash) {
      const touched = await query<ContextRecordRow>(
        `UPDATE context_records SET synced_at = NOW() WHERE organization_id = $1 AND id = $2 RETURNING *`,
        [orgId, existing.rows[0].id]
      );
      return { row: touched.rows[0]!, outcome: "unchanged" };
    }

    const res = await query<ContextRecordRow>(
      `INSERT INTO context_records (
         organization_id, source_id, source_system, external_id, record_type,
         title, content, content_hash, source_url, author_ref, status,
         metadata, permission_scope, source_created_at, source_updated_at, synced_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, NOW())
       ON CONFLICT (organization_id, source_system, external_id) DO UPDATE SET
         source_id = EXCLUDED.source_id,
         record_type = EXCLUDED.record_type,
         title = EXCLUDED.title,
         content = EXCLUDED.content,
         content_hash = EXCLUDED.content_hash,
         source_url = EXCLUDED.source_url,
         author_ref = EXCLUDED.author_ref,
         status = EXCLUDED.status,
         metadata = EXCLUDED.metadata,
         permission_scope = EXCLUDED.permission_scope,
         source_updated_at = EXCLUDED.source_updated_at,
         synced_at = NOW(),
         updated_at = NOW()
       RETURNING *`,
      [
        orgId,
        sourceId,
        input.sourceSystem,
        input.externalId,
        input.recordType,
        input.title.slice(0, 500),
        input.content,
        contentHash,
        input.sourceUrl || null,
        input.authorRef || null,
        input.status || "active",
        JSON.stringify(input.metadata || {}),
        JSON.stringify(input.permissionScope || { visibility: "organization" }),
        input.sourceCreatedAt || null,
        input.sourceUpdatedAt || null,
      ]
    );

    return {
      row: res.rows[0]!,
      outcome: existing.rows[0] ? "updated" : "inserted",
    };
  }

  async listRecords(
    orgId: string,
    filters: {
      sourceId?: string;
      sourceSystem?: string;
      recordType?: string;
      status?: string;
      limit: number;
      offset: number;
    }
  ): Promise<{ items: ContextRecordRow[]; total: number }> {
    const clauses = ["organization_id = $1"];
    const params: unknown[] = [orgId];

    if (filters.sourceId) {
      params.push(filters.sourceId);
      clauses.push(`source_id = $${params.length}`);
    }
    if (filters.sourceSystem) {
      params.push(filters.sourceSystem);
      clauses.push(`source_system = $${params.length}`);
    }
    if (filters.recordType) {
      params.push(filters.recordType);
      clauses.push(`record_type = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      clauses.push(`status = $${params.length}`);
    }

    const where = clauses.join(" AND ");
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM context_records WHERE ${where}`,
      params
    );

    const listParams = [...params, filters.limit, filters.offset];
    const itemsRes = await query<ContextRecordRow>(
      `SELECT * FROM context_records
       WHERE ${where}
       ORDER BY synced_at DESC, updated_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: itemsRes.rows,
      total: Number(countRes.rows[0]?.count || 0),
    };
  }

  // ---------------- Commitments ----------------
  async createCommitment(input: {
    orgId: string;
    sourceRecordId?: string | null;
    projectId?: string | null;
    taskId?: string | null;
    kind: CommitmentKind;
    title: string;
    expectedOutcome: string;
    ownerId?: string | null;
    ownerLabel?: string | null;
    deadline?: string | null;
    confidence?: number;
    ambiguityNotes?: string | null;
    evidenceExcerpt?: string | null;
    sourceReference?: string | null;
    status?: CommitmentStatus;
    requiresConfirmation?: boolean;
    metadata?: Record<string, unknown>;
  }): Promise<CommitmentRow> {
    const res = await query<CommitmentRow>(
      `INSERT INTO commitments (
         organization_id, source_record_id, project_id, task_id, kind,
         title, expected_outcome, owner_id, owner_label, deadline,
         confidence, ambiguity_notes, evidence_excerpt, source_reference,
         status, requires_confirmation, metadata
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
       RETURNING *`,
      [
        input.orgId,
        input.sourceRecordId || null,
        input.projectId || null,
        input.taskId || null,
        input.kind,
        input.title.slice(0, 300),
        input.expectedOutcome,
        input.ownerId || null,
        input.ownerLabel || null,
        input.deadline || null,
        input.confidence ?? 0.7,
        input.ambiguityNotes || null,
        input.evidenceExcerpt || null,
        input.sourceReference || null,
        input.status || "pending_review",
        input.requiresConfirmation ?? (input.status !== "confirmed"),
        JSON.stringify(input.metadata || {}),
      ]
    );
    return res.rows[0]!;
  }

  async getCommitmentById(orgId: string, id: string): Promise<CommitmentRow | null> {
    const res = await query<CommitmentRow>(
      `SELECT * FROM commitments WHERE organization_id = $1 AND id = $2 LIMIT 1`,
      [orgId, id]
    );
    return res.rows[0] || null;
  }

  async listCommitments(
    orgId: string,
    filters: {
      status?: string;
      kind?: string;
      projectId?: string;
      limit: number;
      offset: number;
    }
  ): Promise<{ items: CommitmentRow[]; total: number }> {
    const clauses = ["organization_id = $1"];
    const params: unknown[] = [orgId];

    if (filters.status) {
      params.push(filters.status);
      clauses.push(`status = $${params.length}`);
    }
    if (filters.kind) {
      params.push(filters.kind);
      clauses.push(`kind = $${params.length}`);
    }
    if (filters.projectId) {
      params.push(filters.projectId);
      clauses.push(`project_id = $${params.length}`);
    }

    const where = clauses.join(" AND ");
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM commitments WHERE ${where}`,
      params
    );
    const listParams = [...params, filters.limit, filters.offset];
    const itemsRes = await query<CommitmentRow>(
      `SELECT * FROM commitments
       WHERE ${where}
       ORDER BY created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: itemsRes.rows,
      total: Number(countRes.rows[0]?.count || 0),
    };
  }

  async updateCommitment(
    orgId: string,
    id: string,
    patch: {
      title?: string;
      expectedOutcome?: string;
      projectId?: string | null;
      taskId?: string | null;
      ownerId?: string | null;
      ownerLabel?: string | null;
      deadline?: string | null;
      ambiguityNotes?: string | null;
      status?: CommitmentStatus;
      reviewedBy?: string | null;
    }
  ): Promise<CommitmentRow | null> {
    const sets: string[] = ["updated_at = NOW()"];
    const params: unknown[] = [orgId, id];

    const addField = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    if (patch.title !== undefined) addField("title", patch.title);
    if (patch.expectedOutcome !== undefined) addField("expected_outcome", patch.expectedOutcome);
    if (patch.projectId !== undefined) addField("project_id", patch.projectId);
    if (patch.taskId !== undefined) addField("task_id", patch.taskId);
    if (patch.ownerId !== undefined) addField("owner_id", patch.ownerId);
    if (patch.ownerLabel !== undefined) addField("owner_label", patch.ownerLabel);
    if (patch.deadline !== undefined) addField("deadline", patch.deadline);
    if (patch.ambiguityNotes !== undefined) addField("ambiguity_notes", patch.ambiguityNotes);
    if (patch.status !== undefined) {
      addField("status", patch.status);
      if (patch.status === "confirmed" || patch.status === "rejected") {
        addField("requires_confirmation", false);
        addField("reviewed_at", new Date().toISOString());
        if (patch.reviewedBy) addField("reviewed_by", patch.reviewedBy);
      }
    }

    const res = await query<CommitmentRow>(
      `UPDATE commitments SET ${sets.join(", ")} WHERE organization_id = $1 AND id = $2 RETURNING *`,
      params
    );
    return res.rows[0] || null;
  }

  // ---------------- Relationships ----------------
  async upsertRelationship(input: {
    orgId: string;
    fromType: string;
    fromId: string;
    toType: string;
    toId: string;
    relationType: RelationType;
    confidence?: number;
    provenance?: Record<string, unknown>;
  }): Promise<ContextRelationshipRow> {
    const res = await query<ContextRelationshipRow>(
      `INSERT INTO context_relationships (
         organization_id, from_type, from_id, to_type, to_id, relation_type, confidence, provenance
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
       ON CONFLICT (organization_id, from_type, from_id, to_type, to_id, relation_type) DO UPDATE SET
         confidence = GREATEST(context_relationships.confidence, EXCLUDED.confidence),
         provenance = EXCLUDED.provenance
       RETURNING *`,
      [
        input.orgId,
        input.fromType,
        input.fromId,
        input.toType,
        input.toId,
        input.relationType,
        input.confidence ?? 1,
        JSON.stringify(input.provenance || {}),
      ]
    );
    return res.rows[0]!;
  }

  async listRelationships(
    orgId: string,
    filters: { entityType?: string; entityId?: string; limit?: number }
  ): Promise<ContextRelationshipRow[]> {
    const limit = Math.min(100, Math.max(1, filters.limit || 50));
    if (filters.entityType && filters.entityId) {
      const res = await query<ContextRelationshipRow>(
        `SELECT * FROM context_relationships
         WHERE organization_id = $1
           AND ((from_type = $2 AND from_id = $3) OR (to_type = $2 AND to_id = $3))
         ORDER BY created_at DESC
         LIMIT $4`,
        [orgId, filters.entityType, filters.entityId, limit]
      );
      return res.rows;
    }

    const res = await query<ContextRelationshipRow>(
      `SELECT * FROM context_relationships
       WHERE organization_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [orgId, limit]
    );
    return res.rows;
  }
}

export const contextRepository = new ContextRepository();
