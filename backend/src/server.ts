import { app } from "./app.js";
import { initializeDatabase } from "./db/init.js";
import { pool } from "./db/pool.js";
import { env } from "./config/env.js";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { Server } from "node:http";

const PORT = env.PORT;
const dev = env.NODE_ENV !== "production";

// Determine repository root directory (where .next and package.json reside)
const rootDir =
  fs.existsSync(path.resolve(process.cwd(), ".next")) ||
  fs.existsSync(path.resolve(process.cwd(), "app"))
    ? process.cwd()
    : path.resolve(process.cwd(), "..");

// In development, run Express API-only on :5000 while Next.js runs separately on :3000
// via `npm run dev` (`next dev --webpack`). This prevents duplicate React instances and
// Turbopack symlink panics. Set EMBED_NEXT=true only when intentionally serving both from one process.
const shouldEmbedNext =
  process.env.EMBED_NEXT === "true" ||
  (env.NODE_ENV === "production" &&
    process.env.EMBED_NEXT !== "false" &&
    fs.existsSync(path.join(rootDir, ".next")));

let server: Server;

async function startServer() {
  // Fail fast if PostgreSQL is unavailable, missing, or migrations fail — never print "Online".
  await initializeDatabase();

  if (shouldEmbedNext) {
    // Load Next.js strictly from the root workspace so only ONE copy of React/Next is used.
    const rootRequire = createRequire(path.join(rootDir, "package.json"));
    const nextFactory = rootRequire("next") as (opts: {
      dev: boolean;
      dir: string;
      webpack?: boolean;
    }) => {
      prepare: () => Promise<void>;
      getRequestHandler: () => (req: unknown, res: unknown) => Promise<void> | void;
    };

    const nextApp = nextFactory({ dev, dir: rootDir, webpack: dev ? true : undefined });
    const handle = nextApp.getRequestHandler();
    await nextApp.prepare();

    app.all("*", (req, res) => {
      return handle(req, res);
    });
  } else {
    app.get("/", (_req, res) => {
      res.status(200).json({
        success: true,
        service: "flowmetrics-backend",
        mode: "api-only",
        frontendUrl: env.FRONTEND_URL,
        health: `http://localhost:${PORT}/api/health`,
      });
    });
  }

  server = app.listen(PORT, () => {
    console.log(`=================================================`);
    console.log(` Flowmetrics Enterprise Operations Platform      `);
    console.log(` Status:      Online                            `);
    console.log(` Mode:        ${shouldEmbedNext ? "Unified (API + Next.js)" : "API-only (Frontend at " + env.FRONTEND_URL + ")"}`);
    console.log(` Environment: ${env.NODE_ENV}                  `);
    console.log(` Port:        http://localhost:${PORT}          `);
    console.log(` Health:      http://localhost:${PORT}/api/health`);
    console.log(`=================================================`);
  });

  // Graceful Shutdown Handling
  const handleShutdown = async (signal: string) => {
    console.log(`\n[SHUTDOWN] Received ${signal}. Initiating graceful shutdown...`);

    const forceExitTimer = setTimeout(() => {
      console.error("[SHUTDOWN] Forceful shutdown triggered after timeout.");
      process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    if (server) {
      server.close(async () => {
        console.log("[SHUTDOWN] HTTP server closed. Draining database connection pool...");
        try {
          await pool.end();
          console.log("[SHUTDOWN] Database connection pool cleanly drained.");
        } catch (dbErr) {
          console.error("[SHUTDOWN] Error closing database pool:", dbErr);
        }
        console.log("[SHUTDOWN] Flowmetrics platform shut down successfully.");
        process.exit(0);
      });
    } else {
      process.exit(0);
    }
  };

  process.on("SIGTERM", () => handleShutdown("SIGTERM"));
  process.on("SIGINT", () => handleShutdown("SIGINT"));
}

startServer().catch(async (err) => {
  await pool.end().catch(() => undefined);
  console.error("Failed to start server:", err instanceof Error ? err.message : err);
  process.exit(1);
});
