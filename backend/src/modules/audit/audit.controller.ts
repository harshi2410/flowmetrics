import { Response } from "express";
import { TenantRequest } from "../../middleware/tenant.middleware.js";
import { auditRepository } from "./audit.repository.js";
import { sendSuccess, sendError } from "../../utils/response.js";

export class AuditController {
  async listLogs(req: TenantRequest, res: Response): Promise<void> {
    try {
      if (!req.organizationId) {
        sendError(res, "Forbidden", "Organization context missing", 403);
        return;
      }
      const allLogs = await auditRepository.listLogs(req.organizationId);
      // Members see only their own activity; Owners and Managers see organization-wide activity
      const roleId = req.membership?.roleId;
      const logs =
        roleId === "member"
          ? allLogs.filter(
              (l) =>
                (req.user?.id && l.actor_id === req.user.id) ||
                (req.user?.email && l.actor_email.toLowerCase() === req.user.email.toLowerCase())
            )
          : allLogs;
      sendSuccess(res, logs, 200, {
        message: "Audit logs retrieved",
        scope: roleId === "member" ? "self" : "organization",
      });
    } catch (err: any) {
      sendError(res, "FetchError", err.message || "Failed to list audit logs", 500);
    }
  }
}

export const auditController = new AuditController();
