import { Request, Response, NextFunction } from "express";
import { env } from "../config/env.js";
import { query } from "../db/pool.js";
import { verifyJwt, TokenPayload } from "../utils/jwt.js";
import { sendError } from "../utils/response.js";

export const SESSION_COOKIE_NAME = "flowmetrics_session";
export const JWT_COOKIE_NAME = "flowmetrics_jwt";

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: string;
  name?: string;
  orgId?: string;
  permissions?: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface User {
      id: string;
      email: string;
      role: string;
      name?: string;
      orgId?: string;
      permissions?: string[];
    }
  }
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function parseCookieHeader(cookieHeader?: string | string[]): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  for (const part of raw.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const value = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(value);
      } catch {
        result[key] = value;
      }
    }
  }
  return result;
}

/**
 * Authenticates requests using Flowmetrics' own credentials ONLY (zero Supabase Auth):
 *  1. `Authorization: Bearer <jwt>`
 *  2. HttpOnly `flowmetrics_jwt` cookie
 *  3. HttpOnly `flowmetrics_session` cookie validated against PostgreSQL `sessions`
 */
export async function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const cookies = parseCookieHeader(req.headers.cookie);

  // 1. Check Bearer header or HttpOnly JWT cookie
  const rawHeader = req.headers.authorization;
  const authHeader = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const bearerToken =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.split(" ")[1]?.trim()
      : undefined;

  const jwtCandidate = bearerToken || cookies[JWT_COOKIE_NAME];

  if (jwtCandidate) {
    try {
      const payload: TokenPayload = verifyJwt(jwtCandidate, env.JWT_SECRET);
      req.user = {
        id: payload.sub,
        email: payload.email,
        role: payload.role || "member",
        name: payload.name,
        orgId: payload.orgId,
        permissions: payload.permissions || [],
      };
      return next();
    } catch {
      // If a Bearer header was explicitly sent and failed verification, reject immediately
      if (bearerToken) {
        sendError(res, "Unauthorized", "Invalid or expired authentication token", 401);
        return;
      }
    }
  }

  // 2. Fallback: validate persistent HttpOnly session cookie in PostgreSQL
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (sessionToken) {
    try {
      const dbRes = await query<{
        user_id: string;
        email: string;
        name: string;
        role: string;
        expires_at: Date;
      }>(
        `SELECT s.user_id, u.email, u.name, u.role, s.expires_at
         FROM sessions s
         INNER JOIN admin_users u ON u.id = s.user_id
         WHERE s.session_token = $1
           AND COALESCE(u.is_active, true) = true
         LIMIT 1`,
        [sessionToken]
      );
      if (dbRes.rowCount && dbRes.rows[0]) {
        const row = dbRes.rows[0];
        if (new Date(row.expires_at).getTime() > Date.now()) {
          req.user = {
            id: row.user_id,
            email: row.email,
            name: row.name,
            role: row.role || "member",
            permissions: [],
          };
          return next();
        }
        await query(`DELETE FROM sessions WHERE session_token = $1`, [sessionToken]).catch(
          () => undefined
        );
      }
    } catch {
      // Fail closed if DB verification fails
    }
  }

  sendError(
    res,
    "Unauthorized",
    "Authentication required. Sign in with email/password or Google.",
    401
  );
}
