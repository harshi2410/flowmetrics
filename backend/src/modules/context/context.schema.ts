import { z } from "zod";

export const SourceTypeEnum = z.enum([
  "internal_operations",
  "internal_knowledge",
  "meeting_notes",
  "github",
  "gmail",
  "teams",
  "manual",
]);

export const RecordTypeEnum = z.enum([
  "project",
  "task",
  "ticket",
  "document",
  "meeting_note",
  "decision",
  "requirement",
  "pr",
  "commit",
  "issue",
  "message",
  "evidence",
]);

export const CommitmentKindEnum = z.enum([
  "commitment",
  "decision",
  "requirement",
]);

export const CommitmentStatusEnum = z.enum([
  "pending_review",
  "confirmed",
  "rejected",
  "fulfilled",
  "superseded",
]);

export const RelationTypeEnum = z.enum([
  "supports",
  "tracks",
  "blocks",
  "evidences",
  "conflicts_with",
  "supersedes",
  "derived_from",
  "mentions",
]);

export const CreateSourceSchema = z.object({
  sourceType: SourceTypeEnum,
  name: z.string().trim().min(2).max(255),
  externalRef: z.string().trim().max(255).optional().nullable(),
  config: z.record(z.unknown()).optional(),
});

export const PaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListRecordsQuerySchema = PaginationSchema.extend({
  sourceId: z.string().uuid().optional(),
  sourceSystem: z.string().trim().max(50).optional(),
  recordType: RecordTypeEnum.optional(),
  status: z.enum(["active", "updated", "revoked", "deleted"]).optional(),
});

export const CreateCommitmentSchema = z.object({
  sourceRecordId: z.string().uuid().optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
  taskId: z.string().uuid().optional().nullable(),
  kind: CommitmentKindEnum.default("commitment"),
  title: z.string().trim().min(3).max(300),
  expectedOutcome: z.string().trim().min(3).max(4000),
  ownerId: z.string().uuid().optional().nullable(),
  ownerLabel: z.string().trim().max(255).optional().nullable(),
  deadline: z.string().datetime({ offset: true }).optional().nullable(),
  evidenceExcerpt: z.string().trim().max(2000).optional().nullable(),
  sourceReference: z.string().trim().max(500).optional().nullable(),
  ambiguityNotes: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(["pending_review", "confirmed"]).default("confirmed"),
});

export const UpdateCommitmentSchema = z.object({
  title: z.string().trim().min(3).max(300).optional(),
  expectedOutcome: z.string().trim().min(3).max(4000).optional(),
  projectId: z.string().uuid().optional().nullable(),
  taskId: z.string().uuid().optional().nullable(),
  ownerId: z.string().uuid().optional().nullable(),
  ownerLabel: z.string().trim().max(255).optional().nullable(),
  deadline: z.string().datetime({ offset: true }).optional().nullable(),
  ambiguityNotes: z.string().trim().max(1000).optional().nullable(),
  status: CommitmentStatusEnum.optional(),
});

export const ExtractCommitmentsSchema = z.object({
  text: z.string().trim().min(10, "Provide at least 10 characters of text to analyze").max(25000),
  sourceTitle: z.string().trim().min(2).max(255).default("Meeting Notes"),
  sourceReference: z.string().trim().max(500).optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
  persist: z.boolean().default(true),
});

export const ListCommitmentsQuerySchema = PaginationSchema.extend({
  status: CommitmentStatusEnum.optional(),
  kind: CommitmentKindEnum.optional(),
  projectId: z.string().uuid().optional(),
});

export const CreateRelationshipSchema = z.object({
  fromType: z.string().trim().min(2).max(50),
  fromId: z.string().trim().min(1).max(255),
  toType: z.string().trim().min(2).max(50),
  toId: z.string().trim().min(1).max(255),
  relationType: RelationTypeEnum,
  confidence: z.number().min(0).max(1).default(1),
  provenance: z.record(z.unknown()).optional(),
});

export const ExtractedCommitmentItemSchema = z.object({
  kind: CommitmentKindEnum,
  title: z.string().trim().min(2).max(300),
  expectedOutcome: z.string().trim().min(2).max(2000),
  ownerLabel: z.string().trim().max(255).nullable(),
  deadline: z.string().datetime({ offset: true }).nullable(),
  confidence: z.number().min(0).max(1),
  ambiguityNotes: z.string().trim().max(1000).nullable(),
  evidenceExcerpt: z.string().trim().min(1).max(2000),
  requiresConfirmation: z.boolean(),
});
