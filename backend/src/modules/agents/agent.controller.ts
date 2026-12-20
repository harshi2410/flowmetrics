import { Response } from "express";
import { TenantRequest } from "../../middleware/tenant.middleware.js";
import { agentService } from "./agent.service.js";
import { toolRegistry } from "./tool.registry.js";
import { auditRepository } from "../audit/audit.repository.js";
import {
  canPermissionsApproveRisk,
  requiredApprovalPermissionForRisk,
} from "../organizations/permission.policy.js";
import {
  ExecuteAgentSchema,
  ReviewApprovalSchema,
  RunEvaluationsSchema,
} from "./agent.schema.js";
import { sendSuccess, sendError } from "../../utils/response.js";

export class AgentController {
  async executeAgent(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const validated = ExecuteAgentSchema.parse(req.body);
      const execution = await agentService.triggerAgent(
        req.organizationId,
        validated,
        req.user?.id,
        req.user?.email
      );
      sendSuccess(res, execution, 201, { message: "Agent execution initiated" });
    } catch (err: any) {
      if (err.name === "ZodError") {
        sendError(res, "ValidationError", "Invalid agent request payload", 400, err.errors);
        return;
      }
      sendError(res, "ExecutionError", err.message || "Failed to execute agent", 500);
    }
  }

  async listExecutions(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const executions = await agentService.listExecutions(req.organizationId);
      sendSuccess(res, executions, 200, { message: "Executions retrieved" });
    } catch (err: any) {
      sendError(res, "FetchError", err.message || "Failed to list executions", 500);
    }
  }

  async getTrace(req: TenantRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const trace = await agentService.getExecutionTrace(id);
      if (!trace.execution || trace.execution.organization_id !== req.organizationId) {
        sendError(res, "NotFound", "Execution not found", 404);
        return;
      }
      sendSuccess(res, trace, 200, { message: "Execution trace loaded" });
    } catch (err: any) {
      sendError(res, "TraceError", err.message || "Failed to load trace", 500);
    }
  }

  async listTools(req: TenantRequest, res: Response): Promise<void> {
    try {
      const tools = toolRegistry.listTools().map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
        riskLevel: t.riskLevel,
        requiresApproval: t.requiresApproval,
      }));
      sendSuccess(res, tools, 200, { message: "Registered tools listed" });
    } catch (err: any) {
      sendError(res, "ToolsError", err.message || "Failed to list tools", 500);
    }
  }

  async listApprovals(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const { status } = req.query;
      const approvals = await agentService.listApprovals(
        req.organizationId,
        status ? String(status) : undefined
      );
      sendSuccess(res, approvals, 200, { message: "Approvals retrieved" });
    } catch (err: any) {
      sendError(res, "FetchError", err.message || "Failed to list approvals", 500);
    }
  }

  async resolveApproval(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const { id } = req.params;
      const validated = ReviewApprovalSchema.parse(req.body);

      // Risk-tiered approval gate: high/critical risk requires Owner (agents.approve.high)
      const list = await agentService.listApprovals(req.organizationId);
      const target = list.find((a) => a.id === id);
      if (!target) {
        sendError(res, "NotFound", "Approval request not found", 404);
        return;
      }

      if (!canPermissionsApproveRisk(req.permissions, target.risk_level)) {
        const needed = requiredApprovalPermissionForRisk(target.risk_level);
        void auditRepository.logAction({
          orgId: req.organizationId,
          actorId: req.user?.id,
          actorEmail: req.user?.email || "unknown@flowmetrics.local",
          action: "authorization.denied",
          resourceType: "agent_approval",
          resourceId: id,
          metadata: {
            role: req.membership?.roleId || req.user?.role,
            riskLevel: target.risk_level,
            requiredPermission: needed,
            result: "denied",
          },
        }).catch(() => undefined);
        sendError(
          res,
          "Forbidden",
          `Only an Owner can decide ${target.risk_level}-risk actions (requires '${needed}').`,
          403
        );
        return;
      }

      const resolved = await agentService.resolveApproval(
        req.organizationId,
        id,
        req.user?.id || "admin-user",
        validated,
        req.user?.email
      );
      sendSuccess(res, resolved, 200, { message: `Approval ${validated.action}ed successfully` });
    } catch (err: any) {
      if (err.name === "ZodError") {
        sendError(res, "ValidationError", "Invalid approval payload", 400, err.errors);
        return;
      }
      sendError(res, "ApprovalError", err.message || "Failed to resolve approval", 400);
    }
  }

  async runEvaluations(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const validated = RunEvaluationsSchema.parse(req.body || {});
      const { results, summary } = await agentService.runEvaluations(
        req.organizationId,
        validated.suiteName,
        req.user?.id,
        req.user?.email
      );
      sendSuccess(res, results, 200, {
        message: "Evaluation suite finished",
        ...summary,
      });
    } catch (err: any) {
      sendError(res, "EvalError", err.message || "Failed to run evaluations", 500);
    }
  }

  async listEvaluations(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const evals = await agentService.listEvaluations(req.organizationId);
      sendSuccess(res, evals, 200, { message: "Evaluation history loaded" });
    } catch (err: any) {
      sendError(res, "FetchError", err.message || "Failed to list evaluations", 500);
    }
  }
}

export const agentController = new AgentController();
