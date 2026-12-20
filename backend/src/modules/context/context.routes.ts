import { Router } from "express";
import { authMiddleware } from "../../middleware/auth.middleware.js";
import {
  tenantMiddleware,
  requirePermission,
  type TenantRequest,
} from "../../middleware/tenant.middleware.js";
import { contextController } from "./context.controller.js";

const router = Router();

router.use(authMiddleware);
router.use(tenantMiddleware);

// Context Sources & Sync (Manager/Owner only for writes)
router.get("/sources", requirePermission("context.read"), (req, res) => {
  void contextController.listSources(req as TenantRequest, res);
});
router.post("/sources", requirePermission("context.manage"), (req, res) => {
  void contextController.registerSource(req as TenantRequest, res);
});
router.post("/sources/:id/sync", requirePermission("context.manage"), (req, res) => {
  void contextController.syncSource(req as TenantRequest, res);
});
router.post("/sources/:id/revoke", requirePermission("context.manage"), (req, res) => {
  void contextController.revokeSource(req as TenantRequest, res);
});

// Normalized Context Records & Evidence intake (Member allowed to add evidence/notes)
router.get("/records", requirePermission("context.read"), (req, res) => {
  void contextController.listRecords(req as TenantRequest, res);
});
router.post("/evidence", requirePermission("context.evidence"), (req, res) => {
  void contextController.addEvidence(req as TenantRequest, res);
});

// Commitments, Decisions & Requirements
router.get("/commitments", requirePermission("context.read"), (req, res) => {
  void contextController.listCommitments(req as TenantRequest, res);
});
// Members can propose (forced pending_review)
router.post("/commitments/propose", requirePermission("context.propose"), (req, res) => {
  void contextController.proposeCommitment(req as TenantRequest, res);
});
// Managers & Owners create/confirm/edit/reject/extract
router.post("/commitments", requirePermission("context.manage"), (req, res) => {
  void contextController.createCommitment(req as TenantRequest, res);
});
router.patch("/commitments/:id", requirePermission("context.manage"), (req, res) => {
  void contextController.updateCommitment(req as TenantRequest, res);
});
router.post("/commitments/extract", requirePermission("context.manage"), (req, res) => {
  void contextController.extractCommitments(req as TenantRequest, res);
});

// Graph Relationships
router.get("/relationships", requirePermission("context.read"), (req, res) => {
  void contextController.listRelationships(req as TenantRequest, res);
});
router.post("/relationships", requirePermission("context.manage"), (req, res) => {
  void contextController.createRelationship(req as TenantRequest, res);
});

export default router;
