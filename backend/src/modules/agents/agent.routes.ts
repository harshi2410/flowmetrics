import { Router } from "express";
import { authMiddleware } from "../../middleware/auth.middleware.js";
import {
  tenantMiddleware,
  requirePermission,
  type TenantRequest,
} from "../../middleware/tenant.middleware.js";
import { agentController } from "./agent.controller.js";

const router = Router();

// All agent endpoints require authentication and tenant context
router.use(authMiddleware);
router.use(tenantMiddleware);

// Agent Execution & Tools
router.post("/execute", requirePermission("agents.execute"), (req, res) => {
  void agentController.executeAgent(req as TenantRequest, res);
});
router.get("/tools", requirePermission("agents.read"), (req, res) => {
  void agentController.listTools(req as TenantRequest, res);
});

// Observability & Traces (tenant-verified inside controller)
router.get("/executions", requirePermission("agents.read"), (req, res) => {
  void agentController.listExecutions(req as TenantRequest, res);
});
router.get("/executions/:id/trace", requirePermission("agents.read"), (req, res) => {
  void agentController.getTrace(req as TenantRequest, res);
});

// Approvals Inbox
router.get("/approvals", requirePermission("agents.read"), (req, res) => {
  void agentController.listApprovals(req as TenantRequest, res);
});
router.post("/approvals/:id/review", requirePermission("agents.approve"), (req, res) => {
  void agentController.resolveApproval(req as TenantRequest, res);
});

// Evaluations
router.post("/evaluations/run", requirePermission("agents.configure"), (req, res) => {
  void agentController.runEvaluations(req as TenantRequest, res);
});
router.get("/evaluations", requirePermission("agents.read"), (req, res) => {
  void agentController.listEvaluations(req as TenantRequest, res);
});

export default router;
