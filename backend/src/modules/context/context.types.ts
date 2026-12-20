import crypto from "node:crypto";

export type ContextSourceType =
  | "internal_operations"
  | "internal_knowledge"
  | "meeting_notes"
  | "github"
  | "gmail"
  | "teams"
  | "manual";

export type ContextSourceStatus =
  | "connected"
  | "disconnected"
  | "syncing"
  | "error"
  | "revoked";

export type ContextRecordType =
  | "project"
  | "task"
  | "ticket"
  | "document"
  | "meeting_note"
  | "decision"
  | "requirement"
  | "pr"
  | "commit"
  | "issue"
  | "message"
  | "evidence";

export type CommitmentKind = "commitment" | "decision" | "requirement";
export type CommitmentStatus =
  | "pending_review"
  | "confirmed"
  | "rejected"
  | "fulfilled"
  | "superseded";

export type RelationType =
  | "supports"
  | "tracks"
  | "blocks"
  | "evidences"
  | "conflicts_with"
  | "supersedes"
  | "derived_from"
  | "mentions";

export interface NormalizedRecordInput {
  sourceSystem: ContextSourceType | string;
  externalId: string;
  recordType: ContextRecordType;
  title: string;
  content: string;
  sourceUrl?: string | null;
  authorRef?: string | null;
  status?: "active" | "updated" | "revoked" | "deleted";
  metadata?: Record<string, unknown>;
  permissionScope?: Record<string, unknown>;
  sourceCreatedAt?: Date | string | null;
  sourceUpdatedAt?: Date | string | null;
  suggestedRelations?: Array<{
    fromType: string;
    fromId: string;
    toType: string;
    toId: string;
    relationType: RelationType;
    confidence?: number;
    provenance?: Record<string, unknown>;
  }>;
}

export interface ContextSourceRow {
  id: string;
  organization_id: string;
  source_type: ContextSourceType;
  name: string;
  external_ref: string | null;
  status: ContextSourceStatus;
  config: Record<string, unknown>;
  cursor_state: Record<string, unknown>;
  last_synced_at: string | null;
  last_error: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContextRecordRow {
  id: string;
  organization_id: string;
  source_id: string;
  source_system: string;
  external_id: string;
  record_type: ContextRecordType;
  title: string;
  content: string;
  content_hash: string;
  source_url: string | null;
  author_ref: string | null;
  status: "active" | "updated" | "revoked" | "deleted";
  metadata: Record<string, unknown>;
  permission_scope: Record<string, unknown>;
  source_created_at: string | null;
  source_updated_at: string | null;
  synced_at: string;
  created_at: string;
  updated_at: string;
}

export interface CommitmentRow {
  id: string;
  organization_id: string;
  source_record_id: string | null;
  project_id: string | null;
  task_id: string | null;
  kind: CommitmentKind;
  title: string;
  expected_outcome: string;
  owner_id: string | null;
  owner_label: string | null;
  deadline: string | null;
  confidence: number;
  ambiguity_notes: string | null;
  evidence_excerpt: string | null;
  source_reference: string | null;
  status: CommitmentStatus;
  requires_confirmation: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ContextRelationshipRow {
  id: string;
  organization_id: string;
  from_type: string;
  from_id: string;
  to_type: string;
  to_id: string;
  relation_type: RelationType;
  confidence: number;
  provenance: Record<string, unknown>;
  created_at: string;
}

export interface AdapterFetchResult {
  connected: boolean;
  records: NormalizedRecordInput[];
  nextCursor: Record<string, unknown>;
  error?: string;
}

export interface ContextAdapter {
  sourceType: ContextSourceType;
  isConfigured(source: ContextSourceRow): { configured: boolean; reason?: string };
  fetchRecords(
    orgId: string,
    source: ContextSourceRow,
    sinceCursor: Record<string, unknown>
  ): Promise<AdapterFetchResult>;
}

export interface ExtractedCommitmentCandidate {
  kind: CommitmentKind;
  title: string;
  expectedOutcome: string;
  ownerLabel: string | null;
  deadline: string | null;
  confidence: number;
  ambiguityNotes: string | null;
  evidenceExcerpt: string;
  requiresConfirmation: boolean;
}

export function computeContentHash(parts: {
  title: string;
  content: string;
  status?: string;
}): string {
  const normalized = `${parts.title.trim()}\n${parts.content.trim()}\n${parts.status || "active"}`;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}
