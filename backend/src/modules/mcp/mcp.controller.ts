import { Response } from "express";
import { TenantRequest } from "../../middleware/tenant.middleware.js";
import { toolRegistry } from "../agents/tool.registry.js";
import { agentRepository } from "../agents/agent.repository.js";
import { auditRepository } from "../audit/audit.repository.js";

export class McpController {
  async handleJsonRpc(req: TenantRequest, res: Response): Promise<void> {
    const { jsonrpc, id, method, params } = req.body;

    if (jsonrpc !== "2.0") {
      res.status(400).json({
        jsonrpc: "2.0",
        id: id || null,
        error: { code: -32600, message: "Invalid Request: Expected JSON-RPC 2.0" },
      });
      return;
    }

    try {
      switch (method) {
        case "initialize": {
          res.json({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2024-11-05",
              capabilities: {
                tools: { listChanged: false },
                resources: { subscribe: false, listChanged: false },
              },
              serverInfo: {
                name: "flowmetrics-enterprise-mcp",
                version: "2.0.0",
              },
            },
          });
          return;
        }

        case "tools/list": {
          const tools = toolRegistry.listTools().map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: {
              type: "object",
              properties: Object.fromEntries(
                Object.entries(t.parameters).map(([k, desc]) => [k, { type: "string", description: desc }])
              ),
            },
            annotations: {
              riskLevel: t.riskLevel,
              requiresApproval: t.requiresApproval,
            },
          }));
          res.json({
            jsonrpc: "2.0",
            id,
            result: { tools },
          });
          return;
        }

        case "tools/call": {
          const { name, arguments: args } = params || {};
          const tool = toolRegistry.getTool(name);
          if (!tool) {
            res.json({
              jsonrpc: "2.0",
              id,
              error: { code: -32601, message: `Tool '${name}' not found` },
            });
            return;
          }

          if (!req.organizationId) {
            res.status(403).json({
              jsonrpc: "2.0",
              id,
              error: { code: -32000, message: "Organization tenant context required for tool execution" },
            });
            return;
          }

          const safeArgs = args && typeof args === "object" ? args : {};

          // Enforce Human-in-the-Loop approval gate for high/critical-risk MCP tools
          if (tool.requiresApproval) {
            const exec = await agentRepository.createExecution(
              req.organizationId,
              "mcp_client",
              { tool: name, arguments: safeArgs },
              req.user?.id
            );
            const approval = await agentRepository.createApproval(
              req.organizationId,
              exec.id,
              name,
              `MCP client requested high-risk tool '${name}': ${safeArgs.justification || "Requires operator authorization"}`,
              safeArgs,
              tool.riskLevel
            );
            await agentRepository.updateExecution(exec.id, {
              status: "awaiting_approval",
              output: { approvalId: approval.id, status: "pending_human_review", tool: name },
            });

            await auditRepository.logAction({
              orgId: req.organizationId,
              actorId: req.user?.id,
              actorEmail: req.user?.email || "mcp-client@flowmetrics.system",
              action: "mcp.approval_required",
              resourceType: "agent_approval",
              resourceId: approval.id,
              metadata: { tool: name, executionId: exec.id, riskLevel: tool.riskLevel },
              ipAddress: req.ip,
              userAgent: req.get("user-agent"),
            });

            res.json({
              jsonrpc: "2.0",
              id,
              result: {
                status: "awaiting_approval",
                approvalId: approval.id,
                executionId: exec.id,
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(
                      {
                        status: "awaiting_approval",
                        approvalId: approval.id,
                        executionId: exec.id,
                        message: `Tool '${name}' (${tool.riskLevel} risk) paused for human review in /admin/approvals.`,
                      },
                      null,
                      2
                    ),
                  },
                ],
              },
            });
            return;
          }

          const startCall = Date.now();
          const result = await tool.execute(req.organizationId, safeArgs);

          await auditRepository.logAction({
            orgId: req.organizationId,
            actorId: req.user?.id,
            actorEmail: req.user?.email || "mcp-client@flowmetrics.system",
            action: "mcp.tool_called",
            resourceType: "mcp_tool",
            resourceId: name,
            metadata: { durationMs: Date.now() - startCall, riskLevel: tool.riskLevel },
            ipAddress: req.ip,
            userAgent: req.get("user-agent"),
          });

          res.json({
            jsonrpc: "2.0",
            id,
            result: {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(result, null, 2),
                },
              ],
            },
          });
          return;
        }

        default: {
          res.json({
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Method '${method}' not implemented` },
          });
        }
      }
    } catch (err: any) {
      res.json({
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: err.message || "Internal MCP error" },
      });
    }
  }
}

export const mcpController = new McpController();
