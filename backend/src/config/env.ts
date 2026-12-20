import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const candidateEnvs = [
  path.resolve(process.cwd(), "backend", ".env"),
  path.resolve(process.cwd(), ".env"),
];
const envPath = candidateEnvs.find((p) => fs.existsSync(p));
if (envPath) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

const loadedEnvLabel = envPath
  ? path.relative(process.cwd(), envPath).replace(/\\/g, "/") || ".env"
  : "(process environment only)";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(5000),
  CLIENT_URL: z.string().default("http://localhost:3000"),
  FRONTEND_URL: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  POSTGRES_SERVER: z.string().default("localhost"),
  POSTGRES_PORT: z.coerce.number().default(5432),
  POSTGRES_USER: z.string().default("postgres"),
  POSTGRES_PASSWORD: z.string().default("postgres"),
  POSTGRES_DB: z.string().default("flowmetrics"),
  DATABASE_SSL: z.string().optional().default("false"),
  JWT_SECRET: z
    .string()
    .min(16, "JWT_SECRET must be at least 16 characters for security")
    .default("flowmetrics-enterprise-platform-secret-key-2026"),
  SESSION_SECRET: z.string().min(16, "SESSION_SECRET must be at least 16 characters").optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z
    .string()
    .url()
    .optional()
    .default("http://localhost:5000/api/auth/google/callback"),
  BOOTSTRAP_OWNER_EMAIL: z
    .string()
    .email("BOOTSTRAP_OWNER_EMAIL must be a valid email address")
    .transform((v) => v.trim().toLowerCase())
    .optional(),
  BOOTSTRAP_ORG_NAME: z.string().min(2).max(120).optional().default("Flowmetrics Workspace"),
  OPENAI_API_KEY: z.string().optional(),
  ADMIN_EMAIL: z.string().email().default("admin@flowmetrics.io"),
  ADMIN_PASSWORD: z.string().default("flowmetrics2026"),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  // Report ONLY variable names and issue messages — never print secret values.
  const invalidVars = parsedEnv.error.issues.map((issue) => ({
    variable: issue.path.join(".") || "unknown",
    message: issue.message,
  }));
  console.error(
    `[Env] Invalid configuration in ${loadedEnvLabel}:`,
    invalidVars.map((i) => `${i.variable} (${i.message})`).join("; ")
  );
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Application cannot start in production with invalid environment variables: ${invalidVars.map((i) => i.variable).join(", ")}`
    );
  }
}

// Preserve valid raw values even if an unrelated optional variable failed validation in dev.
const resolved = parsedEnv.success
  ? parsedEnv.data
  : envSchema.parse({
      NODE_ENV: process.env.NODE_ENV === "test" ? "test" : "development",
      PORT: Number(process.env.PORT) || 5000,
      CLIENT_URL: process.env.CLIENT_URL || "http://localhost:3000",
      FRONTEND_URL: process.env.FRONTEND_URL || undefined,
      DATABASE_URL: process.env.DATABASE_URL || undefined,
      POSTGRES_SERVER: process.env.POSTGRES_SERVER || "localhost",
      POSTGRES_PORT: Number(process.env.POSTGRES_PORT) || 5432,
      POSTGRES_USER: process.env.POSTGRES_USER || "postgres",
      POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD || "postgres",
      POSTGRES_DB: process.env.POSTGRES_DB || "flowmetrics",
      DATABASE_SSL: process.env.DATABASE_SSL || "false",
      JWT_SECRET:
        process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16
          ? process.env.JWT_SECRET
          : "flowmetrics-enterprise-platform-secret-key-2026",
      SESSION_SECRET:
        process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
          ? process.env.SESSION_SECRET
          : undefined,
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID?.trim() || undefined,
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET?.trim() || undefined,
      GOOGLE_CALLBACK_URL:
        process.env.GOOGLE_CALLBACK_URL?.trim() || "http://localhost:5000/api/auth/google/callback",
      BOOTSTRAP_OWNER_EMAIL: process.env.BOOTSTRAP_OWNER_EMAIL?.trim().toLowerCase() || undefined,
      BOOTSTRAP_ORG_NAME: process.env.BOOTSTRAP_ORG_NAME?.trim() || "Flowmetrics Workspace",
      OPENAI_API_KEY: process.env.OPENAI_API_KEY || undefined,
      ADMIN_EMAIL: process.env.ADMIN_EMAIL || "admin@flowmetrics.io",
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "flowmetrics2026",
    });

export const env = {
  ...resolved,
  FRONTEND_URL: (resolved.FRONTEND_URL || resolved.CLIENT_URL.split(",")[0] || "http://localhost:3000")
    .trim()
    .replace(/\/$/, ""),
};

// Startup Google OAuth status check (NEVER prints secret values!)
const missingOAuthVars: string[] = [];
if (!env.GOOGLE_CLIENT_ID?.trim()) missingOAuthVars.push("GOOGLE_CLIENT_ID");
if (!env.GOOGLE_CLIENT_SECRET?.trim()) missingOAuthVars.push("GOOGLE_CLIENT_SECRET");
if (!env.GOOGLE_CALLBACK_URL?.trim()) missingOAuthVars.push("GOOGLE_CALLBACK_URL");
if (!env.SESSION_SECRET?.trim()) missingOAuthVars.push("SESSION_SECRET");

if (env.NODE_ENV !== "test") {
  if (missingOAuthVars.length > 0) {
    console.warn(
      `[Auth] Google OAuth disabled (loaded ${loadedEnvLabel}) — missing environment variables: ${missingOAuthVars.join(", ")}.`
    );
  } else {
    console.info(
      `[Auth] Google OAuth configured (loaded ${loadedEnvLabel}, callback: ${env.GOOGLE_CALLBACK_URL}).`
    );
  }
}
