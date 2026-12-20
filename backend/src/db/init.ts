import fs from "node:fs";
import path from "node:path";
import { pool } from "./pool.js";

export type DatabaseFailureKind =
  | "server_unavailable"
  | "database_missing"
  | "auth_failed"
  | "migration_failed"
  | "unknown";

export class DatabaseInitError extends Error {
  readonly kind: DatabaseFailureKind;
  readonly code?: string;
  readonly migrationFile?: string;

  constructor(
    kind: DatabaseFailureKind,
    message: string,
    options?: { code?: string; migrationFile?: string; cause?: unknown }
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "DatabaseInitError";
    this.kind = kind;
    this.code = options?.code;
    this.migrationFile = options?.migrationFile;
  }
}

export function classifyDatabaseError(
  error: unknown,
  migrationFile?: string
): DatabaseInitError {
  if (error instanceof DatabaseInitError) return error;

  const err = error as { code?: string; message?: string };
  const code = err?.code;
  const rawMessage = err?.message || String(error);

  if (code === "3D000" || /database .* does not exist/i.test(rawMessage)) {
    return new DatabaseInitError(
      "database_missing",
      `Database is missing (${rawMessage}). Create the database first (for example: CREATE DATABASE flowmetrics;).`,
      { code, cause: error }
    );
  }

  if (code === "28P01" || code === "28000") {
    return new DatabaseInitError(
      "auth_failed",
      `PostgreSQL authentication failed (${rawMessage}). Verify DATABASE_URL username/password in backend/.env.`,
      { code, cause: error }
    );
  }

  if (
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "57P03"
  ) {
    return new DatabaseInitError(
      "server_unavailable",
      `PostgreSQL server is unavailable (${code || rawMessage}). Start the PostgreSQL service and verify host/port in backend/.env.`,
      { code, cause: error }
    );
  }

  if (migrationFile) {
    return new DatabaseInitError(
      "migration_failed",
      `Migration ${migrationFile} failed: ${rawMessage}`,
      { code, migrationFile, cause: error }
    );
  }

  return new DatabaseInitError(
    "unknown",
    `Database initialization failed: ${rawMessage}`,
    { code, cause: error }
  );
}

function findMigrationsDir(): string | null {
  const possiblePaths = [
    path.resolve(process.cwd(), "sql", "migrations"),
    path.resolve(process.cwd(), "backend", "sql", "migrations"),
    path.resolve(process.cwd(), "dist", "sql", "migrations"),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

function findSqlFile(fileName: string): string | null {
  const possiblePaths = [
    path.resolve(process.cwd(), "sql", fileName),
    path.resolve(process.cwd(), "backend", "sql", fileName),
    path.resolve(process.cwd(), "dist", "sql", fileName),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

export async function initializeDatabase(): Promise<{
  appliedCount: number;
  skippedCount: number;
}> {
  // 1. Explicitly verify connectivity and database existence before running DDL
  try {
    await pool.query("SELECT 1 AS ping");
  } catch (error) {
    const classified = classifyDatabaseError(error);
    console.error(`[DB:${classified.kind}] ${classified.message}`);
    throw classified;
  }

  console.log("Checking and executing PostgreSQL schema migrations...");

  let appliedCount = 0;
  let skippedCount = 0;

  // 2. Ensure migrations ledger exists
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } catch (error) {
    const classified = classifyDatabaseError(error, "schema_migrations");
    console.error(`[DB:${classified.kind}] ${classified.message}`);
    throw classified;
  }

  // 3. Discover and run migrations in order (each wrapped in transaction when safe)
  const migrationsDir = findMigrationsDir();
  if (migrationsDir && fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const migrationName = file.replace(/\.sql$/, "");
      const check = await pool.query(
        "SELECT id FROM schema_migrations WHERE name = $1",
        [migrationName]
      );

      if (check.rowCount && check.rowCount > 0) {
        skippedCount++;
        continue;
      }

      console.log(`Running migration: ${file}...`);
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING",
          [migrationName]
        );
        await client.query("COMMIT");
        appliedCount++;
        console.log(`✓ Migration ${file} successfully applied.`);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        const classified = classifyDatabaseError(error, file);
        console.error(`[DB:${classified.kind}] ${classified.message}`);
        throw classified;
      } finally {
        client.release();
      }
    }
  } else {
    // Fallback to schema.sql ONLY when migrations directory is absent
    const schemaPath = findSqlFile("schema.sql");
    if (schemaPath && fs.existsSync(schemaPath)) {
      try {
        const schemaSql = fs.readFileSync(schemaPath, "utf-8");
        await pool.query(schemaSql);
      } catch (error) {
        const classified = classifyDatabaseError(error, "schema.sql");
        console.error(`[DB:${classified.kind}] ${classified.message}`);
        throw classified;
      }
    }
  }

  // 4. Seed initial pricing plans if empty and seed.sql exists
  const seedPath = findSqlFile("seed.sql");
  if (seedPath && fs.existsSync(seedPath)) {
    try {
      const checkPricing = await pool.query("SELECT COUNT(*) FROM pricing_plans");
      if (Number(checkPricing.rows[0]?.count || 0) === 0) {
        console.log("Seeding initial database records...");
        const seedSql = fs.readFileSync(seedPath, "utf-8");
        await pool.query(seedSql);
        console.log("PostgreSQL database successfully seeded.");
      }
    } catch (error) {
      const classified = classifyDatabaseError(error, "seed.sql");
      console.error(`[DB:${classified.kind}] ${classified.message}`);
      throw classified;
    }
  }

  console.log(
    `✓ Database successfully initialized (${appliedCount} applied, ${skippedCount} already applied).`
  );
  return { appliedCount, skippedCount };
}

// Auto-run if executed directly as script
if (process.argv[1]?.includes("init.ts") || process.argv[1]?.includes("init.js")) {
  initializeDatabase()
    .then(async () => {
      await pool.end().catch(() => undefined);
      console.log("Database setup process complete.");
      process.exit(0);
    })
    .catch(async (err) => {
      await pool.end().catch(() => undefined);
      const kind = err instanceof DatabaseInitError ? err.kind : "unknown";
      console.error(`Database setup failed [${kind}]:`, err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
