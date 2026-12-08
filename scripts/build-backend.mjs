import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const backendDir = path.resolve(process.cwd(), "backend");
const expressDir = path.join(backendDir, "node_modules", "express");

if (!fs.existsSync(expressDir)) {
  console.log("Installing backend dependencies before TypeScript compilation...");
  execSync("npm install --include=dev", { cwd: backendDir, stdio: "inherit" });
}

execSync("npm run build", { cwd: backendDir, stdio: "inherit" });
