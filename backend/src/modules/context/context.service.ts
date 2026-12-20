import crypto from "node:crypto";
import { auditRepository } from "../audit/audit.repository.js";
import { getContextAdapter } from "./context.adapters.js";
import { extractCommitmentsFromText } from "./commitment.extractor.js";
import { contextRepository } from "./context.repository.js";
import type {
  CommitmentKind,
  CommitmentStatus,
  ContextSourceType,
  RelationType,
} from "./context.types.js";

export class ContextService {
  async listSources(orgId: string) {
    const sources = await contextRepository.listSources(orgId);
    return sources.map((source) => {
      const adapter = getContextAdapter(source.source_type);
      const check = adapter ? adapter.isConfigured(source) : { configured: true };
      return {
        ...source,
        configured: check.configured,
        configuration_note: check.reason || null,
      };
    });
  }

  async registerSource(
    orgId: string,
    input: {
      sourceType: ContextSourceType;
      name: string;
      externalRef?: string | null;
      config?: Record<string, unknown>;
    },
    actor: { id?: string; email: string }
  ) {
    // Strip any accidental secret fields from persisted config JSON
    const safeConfig = { ...(input.config || {}) };
    for (const key of Object.keys(safeConfig)) {
      if (/token|secret|password|apikey|api_key|credential/i.test(key)) {
        delete safeConfig[key];
      }
    }

    const adapter = getContextAdapter(input.sourceType);
    const provisional = await contextRepository.upsertSource({
      orgId,
      sourceType: input.sourceType,
      name: input.name,
      externalRef: input.externalRef,
      config: safeConfig,
      status: adapter?.isConfigured({
        id: "",
        organization_id: orgId,
        source_type: input.sourceType,
        name: input.name,
        external_ref: input.externalRef || null,
        status: "disconnected",
        config: safeConfig,
        cursor_state: {},
        last_synced_at: null,
        last_error: null,
        created_by: actor.id || null,
        created_at: "",
        updated_at: "",
      }).configured
        ? "connected"
        : "disconnected",
      createdBy: actor.id || null,
    });

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "context.source_registered",
      resourceType: "context_source",
      resourceId: provisional.id,
      metadata: { sourceType: input.sourceType, name: input.name, externalRef: input.externalRef || null },
    });

    return provisional;
  }

  async syncSource(orgId: string, sourceId: string, actor: { id?: string; email: string }) {
    const source = await contextRepository.getSourceById(orgId, sourceId);
    if (!source) {
      throw Object.assign(new Error("Context source not found."), { statusCode: 404 });
    }
    if (source.status === "revoked") {
      throw Object.assign(new Error("Revoked context source cannot be synced."), { statusCode: 409 });
    }

    const adapter = getContextAdapter(source.source_type);
    if (!adapter) {
      return {
        source,
        inserted: 0,
        updated: 0,
        unchanged: 0,
        relationshipsCreated: 0,
        status: source.status,
        note: "Manual/text sources are populated via ingestion or commitment extraction endpoints.",
      };
    }

    await contextRepository.updateSourceState(orgId, source.id, {
      status: "syncing",
      lastError: null,
    });

    const result = await adapter.fetchRecords(orgId, source, source.cursor_state || {});

    if (!result.connected) {
      const failed = await contextRepository.updateSourceState(orgId, source.id, {
        status: adapter.isConfigured(source).configured ? "error" : "disconnected",
        lastError: result.error || "Connector unavailable.",
      });
      return {
        source: failed,
        inserted: 0,
        updated: 0,
        unchanged: 0,
        relationshipsCreated: 0,
        error: result.error || "Connector unavailable.",
      };
    }

    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    let relationshipsCreated = 0;

    for (const record of result.records) {
      const res = await contextRepository.upsertRecord(orgId, source.id, record);
      if (res.outcome === "inserted") inserted++;
      else if (res.outcome === "updated") updated++;
      else unchanged++;

      if (record.suggestedRelations) {
        for (const rel of record.suggestedRelations) {
          await contextRepository.upsertRelationship({
            orgId,
            fromType: rel.fromType,
            fromId: rel.fromId,
            toType: rel.toType,
            toId: rel.toId,
            relationType: rel.relationType,
            confidence: rel.confidence,
            provenance: rel.provenance,
          });
          relationshipsCreated++;
        }
      }
    }

    const synced = await contextRepository.updateSourceState(orgId, source.id, {
      status: "connected",
      cursorState: result.nextCursor,
      lastSyncedAt: new Date(),
      lastError: null,
    });

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "context.source_synced",
      resourceType: "context_source",
      resourceId: source.id,
      metadata: { sourceType: source.source_type, inserted, updated, unchanged, relationshipsCreated },
    });

    return {
      source: synced,
      inserted,
      updated,
      unchanged,
      relationshipsCreated,
    };
  }

  async revokeSource(orgId: string, sourceId: string, actor: { id?: string; email: string }) {
    const source = await contextRepository.getSourceById(orgId, sourceId);
    if (!source) {
      throw Object.assign(new Error("Context source not found."), { statusCode: 404 });
    }
    const revokedCount = await contextRepository.revokeSourceRecords(orgId, sourceId);
    const updated = await contextRepository.updateSourceState(orgId, sourceId, {
      status: "revoked",
      lastError: "Source access revoked by operator.",
    });

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "context.source_revoked",
      resourceType: "context_source",
      resourceId: sourceId,
      metadata: { revokedRecords: revokedCount },
    });

    return { source: updated, revokedRecords: revokedCount };
  }

  async extractAndPersistCommitments(
    orgId: string,
    input: {
      text: string;
      sourceTitle: string;
      sourceReference?: string | null;
      projectId?: string | null;
      persist: boolean;
    },
    actor: { id?: string; email: string }
  ) {
    const extraction = await extractCommitmentsFromText(input.text);
    if (!input.persist) {
      return {
        extractor: extraction.extractor,
        sourceRecord: null,
        commitments: extraction.items,
      };
    }

    // Ensure a meeting_notes source exists for provenance
    const source = await contextRepository.upsertSource({
      orgId,
      sourceType: "meeting_notes",
      name: "Meeting Notes & Text Intake",
      status: "connected",
      createdBy: actor.id || null,
    });

    const externalId = `note:${crypto
      .createHash("sha256")
      .update(`${input.sourceTitle}\n${input.text.trim()}`)
      .digest("hex")
      .slice(0, 24)}`;

    const { row: sourceRecord } = await contextRepository.upsertRecord(orgId, source.id, {
      sourceSystem: "meeting_notes",
      externalId,
      recordType: "meeting_note",
      title: input.sourceTitle,
      content: input.text,
      sourceUrl: input.sourceReference || null,
      authorRef: actor.email,
      status: "active",
      metadata: { extractor: extraction.extractor },
      sourceCreatedAt: new Date(),
      sourceUpdatedAt: new Date(),
    });

    const persisted = [];
    for (const item of extraction.items) {
      const commitment = await contextRepository.createCommitment({
        orgId,
        sourceRecordId: sourceRecord.id,
        projectId: input.projectId || null,
        kind: item.kind,
        title: item.title,
        expectedOutcome: item.expectedOutcome,
        ownerLabel: item.ownerLabel,
        deadline: item.deadline,
        confidence: item.confidence,
        ambiguityNotes: item.ambiguityNotes,
        evidenceExcerpt: item.evidenceExcerpt,
        sourceReference: input.sourceReference || input.sourceTitle,
        status: "pending_review", // always gated for human confirmation
        requiresConfirmation: true,
        metadata: { extractor: extraction.extractor },
      });

      await contextRepository.upsertRelationship({
        orgId,
        fromType: "commitment",
        fromId: commitment.id,
        toType: "context_record",
        toId: sourceRecord.id,
        relationType: "derived_from",
        confidence: item.confidence,
        provenance: { extractor: extraction.extractor },
      });

      if (input.projectId) {
        await contextRepository.upsertRelationship({
          orgId,
          fromType: "commitment",
          fromId: commitment.id,
          toType: "project",
          toId: input.projectId,
          relationType: "supports",
          confidence: item.confidence,
          provenance: { source: "manual_project_link" },
        });
      }

      persisted.push(commitment);
    }

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "context.commitments_extracted",
      resourceType: "context_record",
      resourceId: sourceRecord.id,
      metadata: { extractor: extraction.extractor, count: persisted.length },
    });

    return {
      extractor: extraction.extractor,
      sourceRecord,
      commitments: persisted,
    };
  }

  async createCommitment(
    orgId: string,
    input: {
      sourceRecordId?: string | null;
      projectId?: string | null;
      taskId?: string | null;
      kind: CommitmentKind;
      title: string;
      expectedOutcome: string;
      ownerId?: string | null;
      ownerLabel?: string | null;
      deadline?: string | null;
      evidenceExcerpt?: string | null;
      sourceReference?: string | null;
      ambiguityNotes?: string | null;
      status: "pending_review" | "confirmed";
    },
    actor: { id?: string; email: string }
  ) {
    const row = await contextRepository.createCommitment({
      orgId,
      ...input,
      confidence: 1,
      requiresConfirmation: input.status !== "confirmed",
    });

    if (input.projectId) {
      await contextRepository.upsertRelationship({
        orgId,
        fromType: "commitment",
        fromId: row.id,
        toType: "project",
        toId: input.projectId,
        relationType: "supports",
        confidence: 1,
        provenance: { source: "operator" },
      });
    }
    if (input.taskId) {
      await contextRepository.upsertRelationship({
        orgId,
        fromType: "task",
        fromId: input.taskId,
        toType: "commitment",
        toId: row.id,
        relationType: "tracks",
        confidence: 1,
        provenance: { source: "operator" },
      });
    }

    await auditRepository.logAction({
      orgId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: "context.commitment_created",
      resourceType: "commitment",
      resourceId: row.id,
      metadata: { kind: row.kind, status: row.status },
    });

    return row;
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
    },
    actor: { id?: string; email: string }
  ) {
    const existing = await contextRepository.getCommitmentById(orgId, id);
    if (!existing) {
      throw Object.assign(new Error("Commitment not found."), { statusCode: 404 });
    }

    const updated = await contextRepository.updateCommitment(orgId, id, {
      ...patch,
      reviewedBy: actor.id || null,
    });

    if (updated && patch.taskId) {
      await contextRepository.upsertRelationship({
        orgId,
        fromType: "task",
        fromId: patch.taskId,
        toType: "commitment",
        toId: updated.id,
        relationType: "tracks",
        confidence: 1,
        provenance: { source: "operator_review" },
      });
    }

    if (updated && patch.status) {
      await auditRepository.logAction({
        orgId,
        actorId: actor.id,
        actorEmail: actor.email,
        action: `context.commitment_${patch.status}`,
        resourceType: "commitment",
        resourceId: updated.id,
        metadata: { previousStatus: existing.status, nextStatus: patch.status },
      });
    }

    return updated;
  }

  async createRelationship(
    orgId: string,
    input: {
      fromType: string;
      fromId: string;
      toType: string;
      toId: string;
      relationType: RelationType;
      confidence?: number;
      provenance?: Record<string, unknown>;
    }
  ) {
    return contextRepository.upsertRelationship({ orgId, ...input });
  }
}

export const contextService = new ContextService();
