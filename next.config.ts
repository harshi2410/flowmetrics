import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const backendTarget = (
  process.env.NEXT_PUBLIC_API_URL ||
  `http://localhost:${process.env.BACKEND_PORT || 5000}`
).replace(/\/$/, "");

// Exact backend Express API prefixes (matches vercel.json).
// Next.js's own /api/health, /api/events, and /api/ai/generate routes are NOT rewritten.
const BACKEND_API_PREFIXES = [
  "auth",
  "organizations",
  "operations",
  "support",
  "knowledge",
  "agents",
  "workflows",
  "audit",
  "mcp",
  "context",
  "drift",
  "pricing",
  "blog",
  "admin",
];

const nextConfig: NextConfig = {
  devIndicators: false,
  async rewrites() {
    if (!isDev) return [];
    return BACKEND_API_PREFIXES.map((prefix) => ({
      source: `/api/${prefix}/:path*`,
      destination: `${backendTarget}/api/${prefix}/:path*`,
    }));
  },
};

export default nextConfig;
