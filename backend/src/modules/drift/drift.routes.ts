import { Router } from "express";
import { authMiddleware } from "../../middleware/auth.middleware.js";
import {
  tenantMiddleware,
  requirePermission,
  type TenantRequest,
} from "../../middleware/tenant.middleware.js";
import { driftController } from "./drift.controller.js";

const router = Router();

router.use(authMiddleware);
router.use(tenantMiddleware);

// Drift findings
router.get("/findings", requirePermission("drift.read"), (req, res) => {
  void driftController.listFindings(req as TenantRequest, res);
});
router.get("/findings/:id", requirePermission("drift.read"), (req, res) => {
  void driftController.getFinding(req as TenantRequest, res);
});
router.post("/detect", requirePermission("drift.manage"), (req, res) => {
  void driftController.runDetection(req as TenantRequest, res);
});
router.post("/findings/:id/acknowledge", requirePermission("drift.manage"), (req, res) => {
  void driftController.acknowledgeFinding(req as TenantRequest, res);
});
router.post("/findings/:id/resolve", requirePermission("drift.manage"), (req, res) => {
  void driftController.resolveFinding(req as TenantRequest, res);
});

// Investigations & Remediation proposals (Manager/Owner only)
router.get("/investigations", requirePermission("drift.read"), (req, res) => {
  void driftController.listInvestigations(req as TenantRequest, res);
});
router.get("/investigations/:id", requirePermission("drift.read"), (req, res) => {
  void driftController.getInvestigation(req as TenantRequest, res);
});
router.post("/findings/:id/investigate", requirePermission("investigations.manage"), (req, res) => {
  void driftController.investigateFinding(req as TenantRequest, res);
});
router.post("/findings/:id/propose-remediation", requirePermission("investigations.manage"), (req, res) => {
  void driftController.proposeRemediation(req as TenantRequest, res);
});

export default router;
