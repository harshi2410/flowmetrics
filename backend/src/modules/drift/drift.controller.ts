import crypto from "node:crypto";
import { Response } from "express";
import { z } from "zod";
import { query } from "../../db/pool.js";
import { auditRepository } from "../audit/audit.repository.js";
import { classifyActionRisk } from "../organizations/permission.policy.js";
import { TenantRequest } from "../../middleware/tenant.middleware.js";
import { sendError, sendSuccess } from "../../utils/response.js";
import { driftRepository } from "./drift.repository.js";
import { driftService } from "./drift.service.js";

const ListFindingsQuerySchema = z.object({
  status: z.enum(["open", "acknowledged", "investigating", "resolved", "dismissed"]).optional(),
  classification: z.enum(["confirmed_drift", "potential_drift", "insufficient_evidence", "resolved_drift"]).optional(),
  severity: z.enum(["critical", "high", "medium", "low"]).optional(),
  findingType: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const ResolveFindingSchema = z.object({
  resolutionNotes: z.string().trim().min(5, "Resolution note (min 5 characters) is required").max(2000),
});

const ProposeRemediationSchema = z.object({
  actionKind: z.string().trim().min(2).max(80),
  toolName: z.string().trim().min(2).max(100),
  proposedAction: z.string().trim().min(5).max(1000),
  payload: z.record(z.unknown()).default({}),
  affectedProjectCount: z.number().int().min(1).max(50).default(1),
  investigationId: z.string().uuid().optional().nullable(),
});

function actorOf(req: TenantRequest) {
  return {
    id: req.user?.id,
    email: req.user?.email || "unknown@flowmetrics.local",
    role: req.membership?.roleId || req.user?.role || "member",
  };
}

function handleError(res: Response, err: unknown, fallback: string) {
  const statusCode = (err as { statusCode?: number })?.statusCode || 500;
  const message = err instanceof Error ? err.message : fallback;
  sendError(res, statusCode === 404 ? "Not Found" : statusCode === 409 ? "Conflict" : "Internal Server Error", message, statusCode);
}

export class DriftController {
  async listFindings(req: TenantRequest, res: Response) {
    const parsed = ListFindingsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid drift findings query", 400, parsed.error.issues);
      return;
    }
    try {
      const data = await driftRepository.listFindings(req.organizationId!, parsed.data);
      // Members only see findings tied to their own work (scoped conservatively)
      const isMember = req.membership?.roleId === "member";
      const items = isMember
        ? data.items.filter((f) =>
            JSON.stringify(f.observed_state || {}).includes(req.user?.id || "__none__") ||
            JSON.stringify(f.related_entities || []).toLowerCase().includes((req.user?.name || "__none__").toLowerCase())
          )
        : data.items;
      sendSuccess(res, items, 200, {
        total: isMember ? items.length : data.total,
        limit: parsed.data.limit,
        offset: parsed.data.offset,
        scope: isMember ? "own" : "organization",
      });
    } catch (err) {
      handleError(res, err, "Failed to list drift findings");
    }
  }

  async getFinding(req: TenantRequest, res: Response) {
    try {
      const finding = await driftRepository.getFindingById(req.organizationId!, req.params.id);
      if (!finding) {
        sendError(res, "Not Found", "Drift finding not found", 404);
        return;
      }
      sendSuccess(res, finding);
    } catch (err) {
      handleError(res, err, "Failed to fetch drift finding");
    }
  }

  async runDetection(req: TenantRequest, res: Response) {
    try {
      const summary = await driftService.runDetection(req.organizationId!, actorOf(req));
      sendSuccess(res, summary);
    } catch (err) {
      handleError(res, err, "Failed to execute drift detection");
    }
  }

  async acknowledgeFinding(req: TenantRequest, res: Response) {
    try {
      const row = await driftService.transitionStatus(
        req.organizationId!,
        req.params.id,
        "acknowledged",
        undefined,
        actorOf(req)
      );
      sendSuccess(res, row);
    } catch (err) {
      handleError(res, err, "Failed to acknowledge drift finding");
    }
  }

  async resolveFinding(req: TenantRequest, res: Response) {
    const parsed = ResolveFindingSchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendError(res, "Validation Error", "A resolution note of at least 5 characters is required.", 400, parsed.error.issues);
      return;
    }
    try {
      const row = await driftService.transitionStatus(
        req.organizationId!,
        req.params.id,
        "resolved",
        parsed.data.resolutionNotes,
        actorOf(req)
      );
      sendSuccess(res, row);
    } catch (err) {
      handleError(res, err, "Failed to resolve drift finding");
    }
  }

  async investigateFinding(req: TenantRequest, res: Response) {
    try {
      const actor = actorOf(req);
      const bundle = await driftService.buildInvestigationBundle(
        req.organizationId!,
        req.params.id,
        actor
      );

      const projectEntity = Array.isArray(bundle.finding.related_entities)
        ? bundle.finding.related_entities.find((e) => e.type === "project")
        : undefined;

      // Persist investigation report cleanly (rules_based unless LLM summarization runs)
      let investigationId: string | null = null;
      try {
        const invRes = await query<{ id: string }>(
          `INSERT INTO investigations (
             organization_id, finding_id, project_id, title, summary,
             analysis_mode, status, evidence_bundle, linked_records,
             suggested_actions, autonomous_execution_allowed, started_by
           )
           VALUES ($1,$2,$3,$4,$5,'rules_based','open',$6::jsonb,$7::jsonb,$8::jsonb,false,$9)
           RETURNING id`,
          [
            req.organizationId!,
            bundle.finding.id,
            projectEntity?.id || null,
            `Investigation: ${bundle.finding.title}`.slice(0, 300),
            bundle.preliminaryExplanation,
            JSON.stringify(bundle.evidenceBundle),
            JSON.stringify(bundle.finding.related_entities || []),
            JSON.stringify(bundle.suggestedNextSteps),
            actor.id || null,
          ]
        );
        investigationId = invRes.rows[0]?.id || null;
      } catch {
        // Fallback safely if migration 013 hasn't been applied yet
      }

      sendSuccess(res, { ...bundle, investigationId, analysisMode: "rules_based" }, 201);
    } catch (err) {
      handleError(res, err, "Failed to build investigation bundle");
    }
  }

  async listInvestigations(req: TenantRequest, res: Response) {
    try {
      const resRows = await query(
        `SELECT id, finding_id, project_id, title, summary, analysis_mode, status,
                linked_records, suggested_actions, autonomous_execution_allowed,
                started_by, created_at, updated_at
         FROM investigations
         WHERE organization_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [req.organizationId!]
      );
      sendSuccess(res, resRows.rows);
    } catch (err) {
      handleError(res, err, "Failed to list investigations");
    }
  }

  async getInvestigation(req: TenantRequest, res: Response) {
    try {
      const resRows = await query(
        `SELECT * FROM investigations WHERE organization_id = $1 AND id = $2 LIMIT 1`,
        [req.organizationId!, req.params.id]
      );
      if (resRows.rowCount === 0) {
        sendError(res, "Not Found", "Investigation not found", 404);
        return;
      }
      sendSuccess(res, resRows.rows[0]);
    } catch (err) {
      handleError(res, err, "Failed to fetch investigation");
    }
  }

  async proposeRemediation(req: TenantRequest, res: Response) {
    const parsed = ProposeRemediationSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, "Validation Error", "Invalid remediation proposal", 400, parsed.error.issues);
      return;
    }

    try {
      const actor = actorOf(req);
      const finding = await driftRepository.getFindingById(req.organizationId!, req.params.id);
      if (!finding) {
        sendError(res, "Not Found", "Drift finding not found", 404);
        return;
      }

      const riskLevel = classifyActionRisk(parsed.data.actionKind, {
        affectedProjectCount: parsed.data.affectedProjectCount,
      });

      const idempotencyKey = crypto
        .createHash("sha256")
        .update(`${req.organizationId}:${finding.id}:${parsed.data.toolName}:${JSON.stringify(parsed.data.payload)}`)
        .digest("hex")
        .slice(0, 32);

      // Reuse existing execution + approvals tables (zero parallel approval system)
      const execRes = await query<{ id: string }>(
        `INSERT INTO agent_executions (organization_id, agent_type, status, input, output, created_by)
         VALUES ($1, 'remediation_proposal', 'awaiting_approval', $2::jsonb, $3::jsonb, $4)
         RETURNING id`,
        [
          req.organizationId!,
          JSON.stringify({ findingId: finding.id, actionKind: parsed.data.actionKind }),
          JSON.stringify({ proposedTool: parsed.data.toolName, riskLevel }),
          actor.id || null,
        ]
      );
      const execId = execRes.rows[0]!.id;

      const approvalRes = await query(
        `INSERT INTO agent_approvals (
           organization_id, execution_id, tool_name, proposed_action,
           payload, risk_level, status, idempotency_key, execution_status,
           finding_id, investigation_id
         )
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,'pending',$7,'pending',$8,$9)
         ON CONFLICT (organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL
         DO UPDATE SET proposed_action = EXCLUDED.proposed_action
         RETURNING *`,
        [
          req.organizationId!,
          execId,
          parsed.data.toolName,
          parsed.data.proposedAction,
          JSON.stringify(parsed.data.payload),
          riskLevel,
          idempotencyKey,
          finding.id,
          parsed.data.investigationId || null,
        ]
      );

      await auditRepository.logAction({
        orgId: req.organizationId!,
        actorId: actor.id,
        actorEmail: actor.email,
        action: "remediation.proposed",
        resourceType: "agent_approval",
        resourceId: String((approvalRes.rows[0] as { id?: string })?.id || ""),
        metadata: {
          role: actor.role,
          findingId: finding.id,
          actionKind: parsed.data.actionKind,
          riskLevel,
          result: "pending_approval",
        },
      });

      sendSuccess(res, approvalRes.rows[0], 201);
    } catch (err) {
      handleError(res, err, "Failed to propose remediation");
    }
  }
}

export const driftController = new DriftController();
