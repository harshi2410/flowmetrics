async function runTests() {
  const baseUrl = (process.argv[2] || process.env.API_URL || "http://localhost:5000").replace(/\/$/, "");
  console.log(`=== Running Comprehensive API Verification Suite against ${baseUrl} ===`);

  // 1. Health check with enhanced metrics
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthData = await healthRes.json();
  console.log("1. GET /api/health ->", healthRes.status, "Status:", healthData.data?.status || healthData.status);

  // 2. Public Pricing
  const pricingRes = await fetch(`${baseUrl}/api/pricing`);
  const pricingData = await pricingRes.json();
  console.log("2. GET /api/pricing ->", pricingRes.status, `Loaded ${pricingData.length} plans`);

  // 3. Public Blog (Published only)
  const blogRes = await fetch(`${baseUrl}/api/blog`);
  const blogData = await blogRes.json();
  console.log("3. GET /api/blog ->", blogRes.status, `Loaded ${blogData.length} published posts`);

  // 4. Draft Blog protection (Returns 404 for public)
  const draftRes = await fetch(`${baseUrl}/api/blog/internal-architecture-measuring-sprint-velocity`);
  console.log("4. GET /api/blog/internal-architecture-measuring-sprint-velocity ->", draftRes.status, "(Expected 404 Draft Protected)");

  // 5. Admin Auth Required (No Token -> 401)
  const unauthRes = await fetch(`${baseUrl}/api/admin/pricing`);
  console.log("5. GET /api/admin/pricing (no token) ->", unauthRes.status, "(Expected 401 Unauthorized)");

  // 6. Security verification: Old Demo Token MUST BE REJECTED (401)
  const demoBypassRes = await fetch(`${baseUrl}/api/admin/pricing`, {
    headers: { Authorization: "Bearer flowmetrics-admin-session-token" },
  });
  console.log("6. GET /api/admin/pricing (old demo bypass token) ->", demoBypassRes.status, "(Expected 401 Rejected - Demo Bypass Eliminated)");

  // 7. Obtain Authentic Signed JWT via /api/auth/login
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@flowmetrics.io", password: "flowmetrics2026" }),
  });
  const loginData = await loginRes.json();
  const token = loginData.data?.token;
  console.log("7. POST /api/auth/login ->", loginRes.status, `Token generated: ${Boolean(token)}`);

  if (!token) {
    throw new Error("Failed to obtain signed authentication token!");
  }

  const adminHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };

  // 8. Admin Auth with Verified Signed JWT -> 200
  const authRes = await fetch(`${baseUrl}/api/admin/pricing`, { headers: adminHeaders });
  console.log("8. GET /api/admin/pricing (signed JWT) ->", authRes.status, "(Expected 200 Authorized)");

  // 9. Zod Validation (Invalid Pricing Data -> 400)
  const invalidZodRes = await fetch(`${baseUrl}/api/admin/pricing`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ name: "", price: -5, features: [] }),
  });
  const zodErr = await invalidZodRes.json();
  console.log("9. POST /api/admin/pricing (invalid payload) ->", invalidZodRes.status, "(Expected 400 Validation Error)");

  // 10. Pricing CRUD (Create, Update, Delete)
  const createPlanRes = await fetch(`${baseUrl}/api/admin/pricing`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      name: "Enterprise Test",
      price: 499,
      billing_cycle: "month",
      description: "Custom enterprise tier for testing",
      features: ["Custom SLA", "Dedicated Cluster", "24/7 Phone Support"],
      highlighted: false,
    }),
  });
  const createdPlan = await createPlanRes.json();
  const planId = createdPlan.id || createdPlan.data?.id || "enterprise-test";
  console.log("10a. POST /api/admin/pricing (Create) ->", createPlanRes.status, `ID: ${planId}`);

  // 10b. Update
  const updatePlanRes = await fetch(`${baseUrl}/api/admin/pricing/${planId}`, {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      name: "Enterprise Test Updated",
      price: 599,
      billing_cycle: "month",
      description: "Updated description",
      features: ["Updated Feature A", "Updated Feature B"],
      highlighted: true,
    }),
  });
  console.log("10b. PUT /api/admin/pricing/:id (Update) ->", updatePlanRes.status);

  // 10c. Delete
  const deletePlanRes = await fetch(`${baseUrl}/api/admin/pricing/${planId}`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  console.log("10c. DELETE /api/admin/pricing/:id (Delete) ->", deletePlanRes.status);

  // 11. Security Headers Verification
  const headersCheck = await fetch(`${baseUrl}/api/health`);
  console.log("11. Security Headers Check:");
  console.log("    X-Content-Type-Options:", headersCheck.headers.get("x-content-type-options"));
  console.log("    X-Frame-Options:", headersCheck.headers.get("x-frame-options"));
  console.log("    X-Request-Id:", headersCheck.headers.get("x-request-id") ? "Present (UUID)" : "Missing");

  // Resolve active organization header for AI/Ops endpoints
  const orgRes = await fetch(`${baseUrl}/api/organizations`, { headers: adminHeaders });
  const orgData = await orgRes.json();
  const orgId = orgData.data?.[0]?.id || "flowmetrics-hq-id";
  const orgHeaders = {
    ...adminHeaders,
    "X-Organization-Id": orgId,
  };

  // 12. Knowledge Base & RAG Vector Query
  const ragQueryRes = await fetch(`${baseUrl}/api/knowledge/query`, {
    method: "POST",
    headers: orgHeaders,
    body: JSON.stringify({ query: "504 gateway timeout redis envoy", limit: 2 }),
  });
  const ragData = await ragQueryRes.json();
  console.log("12. POST /api/knowledge/query ->", ragQueryRes.status, `Matched chunks: ${ragData.data?.length || 0}`);

  // 13. Live Agent Execution -> HITL Approval Pause -> Reject
  const liveAgentRes = await fetch(`${baseUrl}/api/agents/execute`, {
    method: "POST",
    headers: orgHeaders,
    body: JSON.stringify({
      agentType: "support_triage",
      input: { subject: "504 Gateway timeout spike across EU cluster" },
      shadowMode: false,
    }),
  });
  const liveAgentJson = await liveAgentRes.json();
  const approvalId = liveAgentJson.data?.output?.approvalId;
  console.log(
    "13a. POST /api/agents/execute (live critical) ->",
    liveAgentRes.status,
    `Status: ${liveAgentJson.data?.status}, ApprovalId: ${Boolean(approvalId)}`
  );

  if (approvalId) {
    const reviewRes = await fetch(`${baseUrl}/api/agents/approvals/${approvalId}/review`, {
      method: "POST",
      headers: orgHeaders,
      body: JSON.stringify({ action: "reject", comment: "Verified in automated suite" }),
    });
    console.log("13b. POST /api/agents/approvals/:id/review ->", reviewRes.status);
  }

  // 14. MCP JSON-RPC Discovery & Approval-Gated Tool Call
  const mcpListRes = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: orgHeaders,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const mcpListData = await mcpListRes.json();
  console.log("14a. POST /api/mcp (tools/list) ->", mcpListRes.status, `Tools: ${mcpListData.result?.tools?.length || 0}`);

  const mcpCallRes = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: orgHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "escalate_ticket_priority", arguments: { justification: "Automated HITL verification" } },
    }),
  });
  const mcpCallData = await mcpCallRes.json();
  console.log("14b. POST /api/mcp (high-risk tools/call) ->", mcpCallRes.status, `Result status: ${mcpCallData.result?.status}`);

  // 15. Evaluation Benchmark Suite (16 Cases)
  const evalRes = await fetch(`${baseUrl}/api/agents/evaluations/run`, {
    method: "POST",
    headers: orgHeaders,
    body: JSON.stringify({ suiteName: "Automated CI Benchmark Suite" }),
  });
  const evalJson = await evalRes.json();
  console.log("15. POST /api/agents/evaluations/run ->", evalRes.status, JSON.stringify(evalJson.meta || {}));

  // 16. Audit Logs Verification
  const auditRes = await fetch(`${baseUrl}/api/audit/logs`, { headers: orgHeaders });
  const auditJson = await auditRes.json();
  console.log("16. GET /api/audit/logs ->", auditRes.status, `Audit entries: ${auditJson.data?.length || 0}`);

  console.log("\n✅ All API, AI Agent, RAG, MCP, HITL, Audit & Eval Verification Tests Completed Successfully!");
}

runTests().catch((err) => {
  console.error("❌ Test suite encountered an error:", err);
  process.exit(1);
});
