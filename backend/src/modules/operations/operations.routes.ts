import { Router } from "express";
import { authMiddleware } from "../../middleware/auth.middleware.js";
import {
  tenantMiddleware,
  requirePermission,
  type TenantRequest,
} from "../../middleware/tenant.middleware.js";
import { operationsController } from "./operations.controller.js";

const router = Router();

// All operations endpoints require JWT authentication and active Organization membership
router.use(authMiddleware);
router.use(tenantMiddleware);

// Teams
router.get("/teams", requirePermission("projects.read"), (req, res) => {
  void operationsController.listTeams(req as TenantRequest, res);
});
router.post("/teams", requirePermission("projects.create"), (req, res) => {
  void operationsController.createTeam(req as TenantRequest, res);
});

// Projects
router.get("/projects", requirePermission("projects.read"), (req, res) => {
  void operationsController.listProjects(req as TenantRequest, res);
});
router.post("/projects", requirePermission("projects.create"), (req, res) => {
  void operationsController.createProject(req as TenantRequest, res);
});

// Tasks
router.get("/tasks", requirePermission("tasks.read"), (req, res) => {
  void operationsController.listTasks(req as TenantRequest, res);
});
router.post("/tasks", requirePermission("tasks.create"), (req, res) => {
  void operationsController.createTask(req as TenantRequest, res);
});
router.put("/tasks/:id", requirePermission("tasks.update"), (req, res) => {
  void operationsController.updateTask(req as TenantRequest, res);
});

// Workload Metrics
router.get("/workload", requirePermission("projects.read"), (req, res) => {
  void operationsController.getWorkload(req as TenantRequest, res);
});

// Sprints (legacy)
router.get("/sprints", requirePermission("projects.read"), (req, res) => {
  void operationsController.listSprints(req as TenantRequest, res);
});
router.post("/sprints", requirePermission("projects.update"), (req, res) => {
  void operationsController.createSprint(req as TenantRequest, res);
});

export default router;
