/**
 * Pure governance helpers for:
 *  - Post-execution verification (re-read state vs expected outcome)
 *  - Idempotent execution gating
 *  - Optimistic concurrency version matching
 */

export type ExecutionStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "executing"
  | "verified"
  | "failed_verification"
  | "failed";

export interface VerificationResult {
  verified: boolean;
  checkedAt: string;
  mismatches: string[];
  observed: Record<string, unknown> | null;
}

export function canExecuteApproval(approval: {
  status: string;
  execution_status?: string | null;
}): { allowed: boolean; reason?: string; alreadyExecuted?: boolean } {
  if (approval.status === "rejected") {
    return { allowed: false, reason: "Rejected requests cannot be executed." };
  }
  if (approval.status !== "approved") {
    return { allowed: false, reason: "Request must be approved before execution." };
  }
  if (approval.execution_status === "verified") {
    return {
      allowed: false,
      alreadyExecuted: true,
      reason: "Action was already executed and verified (idempotent no-op).",
    };
  }
  if (approval.execution_status === "executing") {
    return { allowed: false, reason: "Action is currently executing." };
  }
  return { allowed: true };
}

export function isVersionMatch(
  expectedVersion: number | undefined,
  currentVersion: number | undefined
): boolean {
  if (expectedVersion === undefined || currentVersion === undefined) return true;
  return expectedVersion === currentVersion;
}

/**
 * Compares an expected key/value map against a freshly re-read database row.
 * Never reports success if any expected field does not match observed state.
 */
export function verifyExpectedState(
  expected: Record<string, unknown> | null | undefined,
  observed: Record<string, unknown> | null
): VerificationResult {
  const checkedAt = new Date().toISOString();
  if (!observed) {
    return {
      verified: false,
      checkedAt,
      mismatches: ["Target row could not be re-read after execution."],
      observed: null,
    };
  }
  if (!expected || Object.keys(expected).length === 0) {
    return {
      verified: true,
      checkedAt,
      mismatches: [],
      observed,
    };
  }

  const mismatches: string[] = [];
  for (const [key, expectedVal] of Object.entries(expected)) {
    const actualVal = observed[key];
    if (expectedVal === undefined) continue;
    if (String(actualVal ?? "") !== String(expectedVal ?? "")) {
      mismatches.push(
        `Field '${key}' expected '${String(expectedVal)}' but observed '${String(actualVal)}'`
      );
    }
  }

  return {
    verified: mismatches.length === 0,
    checkedAt,
    mismatches,
    observed,
  };
}
