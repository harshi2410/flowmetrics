import { z } from "zod";
import crypto from "node:crypto";
import { Response } from "express";
import { TenantRequest } from "../../middleware/tenant.middleware.js";
import { sendError, sendSuccess } from "../../utils/response.js";
import { contextRepository } from "./context.repository.js";
import {
  CreateCommitmentSchema,
  CreateRelationshipSchema,
  CreateSourceSchema,
  ExtractCommitmentsSchema,
  ListCommitmentsQuerySchema,
  ListRecordsQuerySchema,
  UpdateCommitmentSchema,
} from "./context.schema.js";
import { contextService } from "./context.service.js";

function actorOf(req: TenantRequest) {
  return {
    id: req.user?.id,
    email: req.user?.email || "unknown@flowmetrics.local",
  };
}

function handleError(res: Response, err: unknown, fallback: string) {
  const statusCode = (err as { statusCode?: number })?.statusCode || 500;
  const message = err instanceof Error ? err.message : fallback;
  sendError(res, statusCode === 404 ? "Not Found" : statusCode === 409 ? "Conflict" : "Internal Server Error", message, statusCode);
}

export class ContextController {
  async listSources(req: TenantRequest, res: Response) {
    try {
      const items = await contextService.listSources(req.organizationId!);
      sendSuccess(res, items);
    } catch (err) {
      handleError(res, err, "Failed to list context sources");
    }
  }

  async registerSource(req: TenantRequest, res: Response) {
    const parsed = CreateSourceSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid context source payload", 400, parsed.error.issues);
      return;
    }
    try {
      const source = await contextService.registerSource(req.organizationId!, parsed.data, actorOf(req));
      sendSuccess(res, source, 201);
    } catch (err) {
      handleError(res, err, "Failed to register context source");
    }
  }

  async syncSource(req: TenantRequest, res: Response) {
    try {
      const result = await contextService.syncSource(req.organizationId!, req.params.id, actorOf(req));
      sendSuccess(res, result);
    } catch (err) {
      handleError(res, err, "Failed to sync context source");
    }
  }

  async revokeSource(req: TenantRequest, res: Response) {
    try {
      const result = await contextService.revokeSource(req.organizationId!, req.params.id, actorOf(req));
      sendSuccess(res, result);
    } catch (err) {
      handleError(res, err, "Failed to revoke context source");
    }
  }

  async listRecords(req: TenantRequest, res: Response) {
    const parsed = ListRecordsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid record query parameters", 400, parsed.error.issues);
      return;
    }
    try {
      const data = await contextRepository.listRecords(req.organizationId!, parsed.data);
      sendSuccess(res, data.items, 200, {
        total: data.total,
        limit: parsed.data.limit,
        offset: parsed.data.offset,
      });
    } catch (err) {
      handleError(res, err, "Failed to list context records");
    }
  }

  async listCommitments(req: TenantRequest, res: Response) {
    const parsed = ListCommitmentsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid commitment query parameters", 400, parsed.error.issues);
      return;
    }
    try {
      const data = await contextRepository.listCommitments(req.organizationId!, parsed.data);
      sendSuccess(res, data.items, 200, {
        total: data.total,
        limit: parsed.data.limit,
        offset: parsed.data.offset,
      });
    } catch (err) {
      handleError(res, err, "Failed to list commitments");
    }
  }

  async addEvidence(req: TenantRequest, res: Response) {
    const EvidenceSchema = z.object({
      title: z.string().trim().min(3).max(300),
      content: z.string().trim().min(3).max(10000),
      sourceUrl: z.string().url().optional().nullable(),
      entityType: z.enum(["project", "task", "commitment", "drift_finding", "ticket"]).optional(),
      entityId: z.string().trim().min(1).max(255).optional(),
    });
    const parsed = EvidenceSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid evidence payload", 400, parsed.error.issues);
      return;
    }
    try {
      const actor = actorOf(req);
      const source = await contextRepository.upsertSource({
        orgId: req.organizationId!,
        sourceType: "manual",
        name: "Team Evidence & Notes",
        status: "connected",
        createdBy: actor.id || null,
      });
      const externalId = `evidence:${crypto
        .createHash("sha256")
        .update(`${parsed.data.title}\n${parsed.data.content}\n${actor.email}`)
        .digest("hex")
        .slice(0, 24)}`;
      const { row, outcome } = await contextRepository.upsertRecord(req.organizationId!, source.id, {
        sourceSystem: "manual",
        externalId,
        recordType: "evidence",
        title: parsed.data.title,
        content: parsed.data.content,
        sourceUrl: parsed.data.sourceUrl || null,
        authorRef: actor.email,
        status: "active",
        metadata: { addedByRole: req.membership?.roleId || "member" },
        sourceCreatedAt: new Date(),
        sourceUpdatedAt: new Date(),
      });
      if (parsed.data.entityType && parsed.data.entityId) {
        await contextRepository.upsertRelationship({
          orgId: req.organizationId!,
          fromType: "evidence",
          fromId: row.id,
          toType: parsed.data.entityType,
          toId: parsed.data.entityId,
          relationType: "evidences",
          confidence: 1,
          provenance: { addedBy: actor.email, role: req.membership?.roleId || "member" },
        });
      }
      sendSuccess(res, { record: row, outcome }, outcome === "inserted" ? 201 : 200);
    } catch (err) {
      handleError(res, err, "Failed to add evidence");
    }
  }

  async proposeCommitment(req: TenantRequest, res: Response) {
    const parsed = CreateCommitmentSchema.safeParse({
      ...req.body,
      status: "pending_review", // Member proposals can NEVER self-confirm
    });
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid commitment proposal", 400, parsed.error.issues);
      return;
    }
    try {
      const row = await contextService.createCommitment(
        req.organizationId!,
        { ...parsed.data, status: "pending_review" },
        actorOf(req)
      );
      sendSuccess(res, row, 201);
    } catch (err) {
      handleError(res, err, "Failed to propose commitment");
    }
  }

  async createCommitment(req: TenantRequest, res: Response) {
    const parsed = CreateCommitmentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid commitment payload", 400, parsed.error.issues);
      return;
    }
    try {
      const row = await contextService.createCommitment(req.organizationId!, parsed.data, actorOf(req));
      sendSuccess(res, row, 201);
    } catch (err) {
      handleError(res, err, "Failed to create commitment");
    }
  }

  async updateCommitment(req: TenantRequest, res: Response) {
    const parsed = UpdateCommitmentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid commitment update payload", 400, parsed.error.issues);
      return;
    }
    try {
      const row = await contextService.updateCommitment(
        req.organizationId!,
        req.params.id,
        parsed.data,
        actorOf(req)
      );
      sendSuccess(res, row);
    } catch (err) {
      handleError(res, err, "Failed to update commitment");
    }
  }

  async extractCommitments(req: TenantRequest, res: Response) {
    const parsed = ExtractCommitmentsSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid extraction request", 400, parsed.error.issues);
      return;
    }
    try {
      const result = await contextService.extractAndPersistCommitments(
        req.organizationId!,
        parsed.data,
        actorOf(req)
      );
      sendSuccess(res, result, 201);
    } catch (err) {
      handleError(res, err, "Failed to extract commitments");
    }
  }

  async listRelationships(req: TenantRequest, res: Response) {
    try {
      const entityType = typeof req.query.entityType === "string" ? req.query.entityType : undefined;
      const entityId = typeof req.query.entityId === "string" ? req.query.entityId : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const items = await contextRepository.listRelationships(req.organizationId!, {
        entityType,
        entityId,
        limit: Number.isFinite(limit) ? limit : 50,
      });
      sendSuccess(res, items);
    } catch (err) {
      handleError(res, err, "Failed to list relationships");
    }
  }

  async createRelationship(req: TenantRequest, res: Response) {
    const parsed = CreateRelationshipSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid relationship payload", 400, parsed.error.issues);
      return;
    }
    try {
      const row = await contextService.createRelationship(req.organizationId!, parsed.data);
      sendSuccess(res, row, 201);
    } catch (err) {
      handleError(res, err, "Failed to create relationship");
    }
  }
}

export const contextController = new ContextController();
