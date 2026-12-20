import { query } from "../../db/pool.js";
import type {
  AdapterFetchResult,
  ContextAdapter,
  ContextSourceRow,
  NormalizedRecordInput,
} from "./context.types.js";

/**
 * Reads real existing projects, tasks, and support_tickets directly from PostgreSQL
 * and normalizes them into context_records + graph edges without duplicating PM tables.
 */
export class InternalOperationsAdapter implements ContextAdapter {
  sourceType = "internal_operations" as const;

  isConfigured() {
    return { configured: true };
  }

  async fetchRecords(
    orgId: string,
    _source: ContextSourceRow,
    _sinceCursor: Record<string, unknown>
  ): Promise<AdapterFetchResult> {
    const records: NormalizedRecordInput[] = [];

    const [projectsRes, tasksRes, ticketsRes] = await Promise.all([
      query<{
        id: string;
        name: string;
        key: string;
        description: string | null;
        status: string;
        health: string;
        health_reason: string | null;
        target_date: string | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, name, key, description, status, health, health_reason, target_date::text, created_at, updated_at
         FROM projects
         WHERE organization_id = $1`,
        [orgId]
      ),
      query<{
        id: string;
        project_id: string;
        task_number: number;
        title: string;
        description: string | null;
        status: string;
        priority: string;
        due_date: string | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, project_id, task_number, title, description, status, priority, due_date::text, created_at, updated_at
         FROM tasks
         WHERE organization_id = $1`,
        [orgId]
      ),
      query<{
        id: string;
        ticket_number: number;
        subject: string;
        description: string;
        priority: string;
        status: string;
        requester_email: string;
        sla_due_at: Date | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, ticket_number, subject, description, priority, status, requester_email, sla_due_at, created_at, updated_at
         FROM support_tickets
         WHERE organization_id = $1`,
        [orgId]
      ),
    ]);

    for (const p of projectsRes.rows) {
      records.push({
        sourceSystem: this.sourceType,
        externalId: `project:${p.id}`,
        recordType: "project",
        title: `[${p.key}] ${p.name}`,
        content: [
          p.description || "",
          `Status: ${p.status}`,
          `Health: ${p.health}`,
          p.health_reason ? `Health reason: ${p.health_reason}` : "",
          p.target_date ? `Target date: ${p.target_date}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        status: p.status === "archived" ? "deleted" : "active",
        metadata: {
          projectId: p.id,
          key: p.key,
          projectStatus: p.status,
          health: p.health,
          healthReason: p.health_reason,
          targetDate: p.target_date,
        },
        sourceCreatedAt: p.created_at,
        sourceUpdatedAt: p.updated_at,
      });
    }

    for (const t of tasksRes.rows) {
      records.push({
        sourceSystem: this.sourceType,
        externalId: `task:${t.id}`,
        recordType: "task",
        title: `#${t.task_number} ${t.title}`,
        content: [
          t.description || "",
          `Status: ${t.status}`,
          `Priority: ${t.priority}`,
          t.due_date ? `Due date: ${t.due_date}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        status: "active",
        metadata: {
          taskId: t.id,
          projectId: t.project_id,
          taskStatus: t.status,
          priority: t.priority,
          dueDate: t.due_date,
        },
        sourceCreatedAt: t.created_at,
        sourceUpdatedAt: t.updated_at,
        suggestedRelations: [
          {
            fromType: "task",
            fromId: t.id,
            toType: "project",
            toId: t.project_id,
            relationType: "supports",
            confidence: 1,
            provenance: { source: "internal_operations" },
          },
        ],
      });
    }

    for (const tk of ticketsRes.rows) {
      records.push({
        sourceSystem: this.sourceType,
        externalId: `ticket:${tk.id}`,
        recordType: "ticket",
        title: `Incident #${tk.ticket_number}: ${tk.subject}`,
        content: tk.description || tk.subject,
        authorRef: tk.requester_email,
        status: "active",
        metadata: {
          ticketId: tk.id,
          ticketNumber: tk.ticket_number,
          priority: tk.priority,
          ticketStatus: tk.status,
          slaDueAt: tk.sla_due_at ? tk.sla_due_at.toISOString() : null,
        },
        sourceCreatedAt: tk.created_at,
        sourceUpdatedAt: tk.updated_at,
      });
    }

    return {
      connected: true,
      records,
      nextCursor: { lastSyncedAt: new Date().toISOString() },
    };
  }
}

/**
 * Normalizes existing knowledge_documents into context_records.
 */
export class InternalKnowledgeAdapter implements ContextAdapter {
  sourceType = "internal_knowledge" as const;

  isConfigured() {
    return { configured: true };
  }

  async fetchRecords(
    orgId: string,
    _source: ContextSourceRow,
    _sinceCursor: Record<string, unknown>
  ): Promise<AdapterFetchResult> {
    const res = await query<{
      id: string;
      title: string;
      source_type: string;
      content: string;
      status: string;
      metadata: Record<string, unknown>;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, title, source_type, content, status, metadata, created_at, updated_at
       FROM knowledge_documents
       WHERE organization_id = $1`,
      [orgId]
    );

    const records: NormalizedRecordInput[] = res.rows.map((doc) => ({
      sourceSystem: this.sourceType,
      externalId: `document:${doc.id}`,
      recordType: "document",
      title: doc.title,
      content: doc.content,
      status: doc.status === "failed" ? "revoked" : "active",
      metadata: {
        documentId: doc.id,
        knowledgeSourceType: doc.source_type,
        ...(doc.metadata || {}),
      },
      sourceCreatedAt: doc.created_at,
      sourceUpdatedAt: doc.updated_at,
    }));

    return {
      connected: true,
      records,
      nextCursor: { lastSyncedAt: new Date().toISOString() },
    };
  }
}

/**
 * Real GitHub REST API adapter — requires GITHUB_TOKEN env var and external_ref ("owner/repo").
 * Never fabricates pull requests or commits when credentials or repo ref are absent.
 */
export class GitHubConnectorAdapter implements ContextAdapter {
  sourceType = "github" as const;

  isConfigured(source: ContextSourceRow): { configured: boolean; reason?: string } {
    const token = process.env.GITHUB_TOKEN;
    if (!token || token.trim().length === 0) {
      return {
        configured: false,
        reason: "GITHUB_TOKEN environment variable is not configured on the backend.",
      };
    }
    const repo = source.external_ref?.trim();
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return {
        configured: false,
        reason: "Provide a valid GitHub repository slug (owner/repo) in externalRef.",
      };
    }
    return { configured: true };
  }

  async fetchRecords(
    _orgId: string,
    source: ContextSourceRow,
    sinceCursor: Record<string, unknown>
  ): Promise<AdapterFetchResult> {
    const check = this.isConfigured(source);
    if (!check.configured) {
      return {
        connected: false,
        records: [],
        nextCursor: sinceCursor,
        error: check.reason,
      };
    }

    const token = process.env.GITHUB_TOKEN!.trim();
    const repo = source.external_ref!.trim();
    const sinceParam =
      typeof sinceCursor.lastSyncedAt === "string"
        ? `&since=${encodeURIComponent(sinceCursor.lastSyncedAt)}`
        : "";

    try {
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "flowmetrics-context-sync",
      };

      const [prsRes, issuesRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${repo}/pulls?state=all&per_page=25&sort=updated&direction=desc`, {
          headers,
        }),
        fetch(`https://api.github.com/repos/${repo}/issues?state=all&per_page=25&sort=updated&direction=desc${sinceParam}`, {
          headers,
        }),
      ]);

      if (!prsRes.ok) {
        return {
          connected: false,
          records: [],
          nextCursor: sinceCursor,
          error: `GitHub API returned HTTP ${prsRes.status} while fetching pull requests for ${repo}.`,
        };
      }

      interface GitHubPull {
        number: number;
        title: string;
        body?: string | null;
        html_url?: string | null;
        user?: { login?: string | null } | null;
        state: string;
        merged_at?: string | null;
        head?: { ref?: string | null } | null;
        base?: { ref?: string | null } | null;
        created_at?: string | null;
        updated_at?: string | null;
      }
      interface GitHubIssue {
        number: number;
        title: string;
        body?: string | null;
        html_url?: string | null;
        user?: { login?: string | null } | null;
        state: string;
        pull_request?: unknown;
        labels?: Array<{ name?: string }>;
        created_at?: string | null;
        updated_at?: string | null;
      }

      const prs = (await prsRes.json()) as GitHubPull[];
      const issues = issuesRes.ok ? ((await issuesRes.json()) as GitHubIssue[]) : [];

      const records: NormalizedRecordInput[] = [];

      for (const pr of prs) {
        records.push({
          sourceSystem: "github",
          externalId: `${repo}:pr:${pr.number}`,
          recordType: "pr",
          title: `PR #${pr.number}: ${pr.title}`,
          content: String(pr.body || ""),
          sourceUrl: pr.html_url || null,
          authorRef: pr.user?.login || null,
          status: pr.state === "closed" && !pr.merged_at ? "deleted" : "active",
          metadata: {
            repo,
            number: pr.number,
            state: pr.state,
            merged: Boolean(pr.merged_at),
            headRef: pr.head?.ref,
            baseRef: pr.base?.ref,
          },
          sourceCreatedAt: pr.created_at || null,
          sourceUpdatedAt: pr.updated_at || null,
        });
      }

      for (const issue of issues) {
        if (issue.pull_request) continue; // already ingested above
        records.push({
          sourceSystem: "github",
          externalId: `${repo}:issue:${issue.number}`,
          recordType: "issue",
          title: `Issue #${issue.number}: ${issue.title}`,
          content: String(issue.body || ""),
          sourceUrl: issue.html_url || null,
          authorRef: issue.user?.login || null,
          status: issue.state === "closed" ? "updated" : "active",
          metadata: {
            repo,
            number: issue.number,
            state: issue.state,
            labels: Array.isArray(issue.labels)
              ? issue.labels.map((l: { name?: string }) => l.name).filter(Boolean)
              : [],
          },
          sourceCreatedAt: issue.created_at || null,
          sourceUpdatedAt: issue.updated_at || null,
        });
      }

      return {
        connected: true,
        records,
        nextCursor: { lastSyncedAt: new Date().toISOString() },
      };
    } catch (err) {
      return {
        connected: false,
        records: [],
        nextCursor: sinceCursor,
        error: err instanceof Error ? err.message : "Failed to reach GitHub API.",
      };
    }
  }
}

/**
 * Clean disconnected adapter contract for future external connectors (Gmail, Teams).
 */
export class DisconnectedExternalAdapter implements ContextAdapter {
  constructor(
    public sourceType: "gmail" | "teams",
    private envVarHint: string
  ) {}

  isConfigured() {
    return {
      configured: false,
      reason: `${this.sourceType.toUpperCase()} connector is not authorized yet (${this.envVarHint} not configured).`,
    };
  }

  async fetchRecords(
    _orgId: string,
    _source: ContextSourceRow,
    sinceCursor: Record<string, unknown>
  ): Promise<AdapterFetchResult> {
    const check = this.isConfigured();
    return {
      connected: false,
      records: [],
      nextCursor: sinceCursor,
      error: check.reason,
    };
  }
}

const adapterMap: Partial<Record<string, ContextAdapter>> = {
  internal_operations: new InternalOperationsAdapter(),
  internal_knowledge: new InternalKnowledgeAdapter(),
  github: new GitHubConnectorAdapter(),
  gmail: new DisconnectedExternalAdapter("gmail", "GMAIL_CLIENT_ID"),
  teams: new DisconnectedExternalAdapter("teams", "TEAMS_CLIENT_ID"),
};

export function getContextAdapter(sourceType: string): ContextAdapter | undefined {
  return adapterMap[sourceType];
}
