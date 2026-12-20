/**
 * SINGLE SOURCE OF TRUTH for Flowmetrics' 3-role permission matrix and risk classification.
 *
 * Roles:
 *   - owner:   Full organization control, members, governance policy, high-risk approvals.
 *   - manager: Delivery & operations, investigations, normal-risk approvals (replaces org_admin, operations_manager, project_manager).
 *   - member:  Assigned work, add evidence, propose commitments, scoped context/activity (replaces team_member, viewer).
 *
 * Runtime authorization ALWAYS enforces DB-loaded permissions via tenantMiddleware + requirePermission.
 */

export const ROLE_IDS = ["owner", "manager", "member"] as const;
export type RoleId = (typeof ROLE_IDS)[number];

export type RiskLevel = "low" | "medium" | "high";

export function mapLegacyRole(role: string | null | undefined): RoleId {
  switch ((role || "").toLowerCase().trim()) {
    case "owner":
      return "owner";
    case "manager":
    case "org_admin":
    case "operations_manager":
    case "project_manager":
    case "support_manager":
      return "manager";
    case "member":
    case "team_member":
    case "support_agent":
    case "viewer":
    default:
      return "member";
  }
}

export function isValidRole(role: string): role is RoleId {
  return (ROLE_IDS as readonly string[]).includes(role);
}

export function hasPermission(
  grantedPermissions: readonly string[] | undefined,
  requiredPermission: string
): boolean {
  if (!grantedPermissions || grantedPermissions.length === 0) return false;
  return (
    grantedPermissions.includes("*") ||
    grantedPermissions.includes(requiredPermission)
  );
}

export const OWNER_ONLY_PERMISSIONS = [
  "organization.transfer",
  "organization.manage",
  "projects.delete",
  "members.invite",
  "members.manage",
  "agents.configure",
  "agents.approve.high",
  "website.manage",
] as const;

export const CANONICAL_ROLE_PERMISSIONS: Record<RoleId, readonly string[]> = {
  owner: ["*"],
  manager: [
    "organization.read",
    "members.read",
    "projects.read",
    "projects.create",
    "projects.update",
    "tasks.read",
    "tasks.create",
    "tasks.update",
    "tasks.assign",
    "tickets.read",
    "tickets.manage",
    "knowledge.read",
    "knowledge.manage",
    "context.read",
    "context.evidence",
    "context.propose",
    "context.manage",
    "drift.read",
    "drift.manage",
    "investigations.manage",
    "agents.read",
    "agents.execute",
    "agents.approve.standard",
    "agents.approve",
    "workflows.manage",
    "audit.read",
  ],
  member: [
    "organization.read",
    "members.read",
    "projects.read",
    "tasks.read",
    "tasks.create",
    "tasks.update",
    "tickets.read",
    "knowledge.read",
    "context.read",
    "context.evidence",
    "context.propose",
    "drift.read",
    "agents.read",
    "audit.read",
  ],
};

/**
 * Shared risk classifier (single source of truth across backend services, approvals, and tools).
 *
 *   - low:    add note, add evidence, acknowledge finding
 *   - medium: create task, reassign task, change task due date, create dependency task
 *   - high:   change commitment due date or owner, close commitment, change permissions,
 *             escalate critical incident, or any action affecting >1 project
 */
export type GovernedActionKind =
  | "add_note"
  | "add_internal_note"
  | "add_evidence"
  | "acknowledge_finding"
  | "create_task"
  | "create_operations_task"
  | "create_dependency_task"
  | "reassign_task"
  | "change_task_due_date"
  | "update_task_status"
  | "update_ticket_status"
  | "change_commitment_due_date"
  | "change_commitment_owner"
  | "close_commitment"
  | "change_permissions"
  | "escalate_ticket_priority"
  | "multi_project_change";

export function classifyActionRisk(
  actionKind: GovernedActionKind | string,
  options?: { affectedProjectCount?: number }
): RiskLevel {
  if (options?.affectedProjectCount && options.affectedProjectCount > 1) {
    return "high";
  }

  switch (actionKind) {
    case "add_note":
    case "add_internal_note":
    case "add_evidence":
    case "acknowledge_finding":
    case "update_task_status":
    case "update_ticket_status":
      return "low";

    case "create_task":
    case "create_operations_task":
    case "create_dependency_task":
    case "reassign_task":
    case "change_task_due_date":
      return "medium";

    case "change_commitment_due_date":
    case "change_commitment_owner":
    case "close_commitment":
    case "change_permissions":
    case "escalate_ticket_priority":
    case "multi_project_change":
    default:
      // Fail safe: unknown action types default to high risk (Owner approval required)
      return "high";
  }
}

export function requiredApprovalPermissionForRisk(riskLevel: RiskLevel | string): string {
  return riskLevel === "high" || riskLevel === "critical"
    ? "agents.approve.high"
    : "agents.approve.standard";
}

export function canRoleApproveRisk(roleId: RoleId | string, riskLevel: RiskLevel | string): boolean {
  const normalized = mapLegacyRole(roleId);
  if (riskLevel === "high" || riskLevel === "critical") {
    return normalized === "owner";
  }
  return normalized === "owner" || normalized === "manager";
}

export function canPermissionsApproveRisk(
  permissions: readonly string[] | undefined,
  riskLevel: RiskLevel | string
): boolean {
  return hasPermission(permissions, requiredApprovalPermissionForRisk(riskLevel));
}
