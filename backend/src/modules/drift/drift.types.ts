import type {
  CommitmentRow,
  ContextRecordRow,
  ContextRelationshipRow,
} from "../context/context.types.js";

export type DriftFindingType =
  | "commitment_untracked"
  | "commitment_overdue"
  | "requirement_missing_evidence"
  | "blocked_active_commitment"
  | "source_conflicts_decision"
  | "completed_task_missing_evidence";

export type DriftClassification =
  | "confirmed_drift"
  | "potential_drift"
  | "insufficient_evidence"
  | "resolved_drift";

export type DriftSeverity = "critical" | "high" | "medium" | "low";

export type DriftStatus =
  | "open"
  | "acknowledged"
  | "investigating"
  | "resolved"
  | "dismissed";

export interface RelatedEntityRef {
  type: string;
  id: string;
  label: string;
}

export interface EvidenceRef {
  sourceSystem: string;
  recordId: string | null;
  excerpt: string;
  url?: string | null;
}

export interface DriftCandidate {
  dedupeKey: string;
  findingType: DriftFindingType;
  classification: Exclude<DriftClassification, "resolved_drift">;
  severity: DriftSeverity;
  title: string;
  explanation: string;
  expectedState: Record<string, unknown>;
  observedState: Record<string, unknown>;
  relatedEntities: RelatedEntityRef[];
  evidenceRefs: EvidenceRef[];
  confidence: number;
}

export interface DriftFindingRow {
  id: string;
  organization_id: string;
  dedupe_key: string;
  finding_type: DriftFindingType;
  classification: DriftClassification;
  severity: DriftSeverity;
  title: string;
  explanation: string;
  expected_state: Record<string, unknown>;
  observed_state: Record<string, unknown>;
  related_entities: RelatedEntityRef[];
  evidence_refs: EvidenceRef[];
  confidence: number;
  status: DriftStatus;
  resolution_notes: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  detected_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectSnapshot {
  id: string;
  key: string;
  name: string;
  status: string;
  health: string;
  health_reason: string | null;
}

export interface TaskSnapshot {
  id: string;
  project_id: string;
  task_number: number;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
}

export interface DriftEvaluationSnapshot {
  commitments: CommitmentRow[];
  projects: ProjectSnapshot[];
  tasks: TaskSnapshot[];
  records: ContextRecordRow[];
  relationships: ContextRelationshipRow[];
  hasConnectedEvidenceSource: boolean;
}
