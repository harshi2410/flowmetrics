-- ==============================================================================
-- 010_complete_running_software_demo.sql
-- Enriches every module so the full Flowmetrics SaaS runs like a live company:
-- 5th project + sprint, balanced workload tasks, invitations, ticket replies,
-- 5th RAG runbook, resolved/rejected approvals, workflows & analytics events.
-- ==============================================================================

DO $$
DECLARE
    v_org_id UUID;
    v_admin_id UUID;
    v_maya_id UUID;
    v_rohan_id UUID;
    v_sneha_id UUID;
    v_alex_id UUID;

    v_team_sre UUID;
    v_team_support UUID;

    v_proj_aiops UUID;
    v_sprint_aiops UUID;

    v_queue_tier1 UUID;
    v_queue_sec UUID;

    v_tkt_4818 UUID;
    v_tkt_4805 UUID;
    v_tkt_4822 UUID;

    v_doc_5 UUID;
    v_exec_ops UUID;
BEGIN
    SELECT id INTO v_org_id FROM organizations WHERE slug = 'flowmetrics-hq' LIMIT 1;
    IF v_org_id IS NULL THEN
        RETURN;
    END IF;

    SELECT id INTO v_admin_id FROM admin_users WHERE email = 'admin@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_maya_id FROM admin_users WHERE email = 'maya.lin@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_rohan_id FROM admin_users WHERE email = 'rohan.mehta@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_sneha_id FROM admin_users WHERE email = 'sneha.iyer@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_alex_id FROM admin_users WHERE email = 'alex.rivera@flowmetrics.io' LIMIT 1;

    SELECT id INTO v_team_sre FROM teams WHERE organization_id = v_org_id AND name = 'Enterprise Reliability & SRE' LIMIT 1;
    SELECT id INTO v_team_support FROM teams WHERE organization_id = v_org_id AND name = 'Customer Success & Triage' LIMIT 1;

    -- 1. Ensure each team has multi-engineer roster
    IF v_team_sre IS NOT NULL AND v_maya_id IS NOT NULL THEN
        INSERT INTO team_members (team_id, user_id, weekly_capacity_hours, role)
        VALUES (v_team_sre, v_maya_id, 40.0, 'member')
        ON CONFLICT (team_id, user_id) DO NOTHING;
    END IF;
    IF v_team_support IS NOT NULL AND v_alex_id IS NOT NULL THEN
        INSERT INTO team_members (team_id, user_id, weekly_capacity_hours, role)
        VALUES
            (v_team_support, v_alex_id, 40.0, 'member'),
            (v_team_support, v_rohan_id, 40.0, 'member')
        ON CONFLICT (team_id, user_id) DO NOTHING;
    END IF;

    -- 2. 5th Project (AIOPS) + Sprint + Tasks (gives balanced utilization across Maya, Sneha, Alex, Rohan)
    INSERT INTO projects (organization_id, name, key, description, manager_id, team_id, status, target_date, health, health_reason)
    VALUES (
        v_org_id,
        'Autonomous Incident Auto-Remediation',
        'AIOPS',
        'Closed-loop MCP runbook execution with Human-in-the-Loop approval gates and regression evals.',
        v_maya_id,
        v_team_sre,
        'active',
        CURRENT_DATE + INTERVAL '35 days',
        'healthy',
        '100% evaluation accuracy achieved across 16 regression and injection scenarios.'
    )
    ON CONFLICT (organization_id, key) DO NOTHING;

    SELECT id INTO v_proj_aiops FROM projects WHERE organization_id = v_org_id AND key = 'AIOPS' LIMIT 1;

    IF v_proj_aiops IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM sprints WHERE project_id = v_proj_aiops) THEN
            INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
            VALUES (
                v_proj_aiops,
                'AIOPS Sprint 1: Self-Healing Runbooks',
                'Connect MCP tool registry to Kubernetes autoscaler behind critical HITL checks.',
                CURRENT_DATE + INTERVAL '7 days',
                CURRENT_DATE + INTERVAL '21 days',
                'planned'
            )
            RETURNING id INTO v_sprint_aiops;
        ELSE
            SELECT id INTO v_sprint_aiops FROM sprints WHERE project_id = v_proj_aiops LIMIT 1;
        END IF;

        INSERT INTO tasks (organization_id, project_id, sprint_id, task_number, title, description, status, priority, assignee_id, reporter_id, estimated_hours, actual_hours, due_date, labels)
        VALUES
            (v_org_id, v_proj_aiops, v_sprint_aiops, 501, 'Wire OpenAI text-embedding-3-small into pgvector ingest', 'Batch chunk embeddings with deterministic fallback when offline.', 'done', 'high', v_maya_id, v_admin_id, 8.0, 8.0, CURRENT_DATE - INTERVAL '1 day', '["ai", "rag"]'::jsonb),
            (v_org_id, v_proj_aiops, v_sprint_aiops, 502, 'Add token cost estimator to Observability deck', 'Track prompt/completion tokens and blended USD rates per trace.', 'in_progress', 'medium', v_maya_id, v_maya_id, 12.0, 6.0, CURRENT_DATE + INTERVAL '5 days', '["observability"]'::jsonb),
            (v_org_id, v_proj_aiops, v_sprint_aiops, 503, 'Support Slack interactive buttons for HITL approvals', 'Allow engineering leads to approve/reject pending tool calls from Slack.', 'to_do', 'high', v_maya_id, v_rohan_id, 8.0, 0.0, CURRENT_DATE + INTERVAL '10 days', '["hitl", "integrations"]'::jsonb)
        ON CONFLICT (project_id, task_number) DO NOTHING;
    END IF;

    -- 3. Additional Support Tickets (covering waiting_customer and resolved) + Comments
    SELECT id INTO v_queue_tier1 FROM support_queues WHERE organization_id = v_org_id AND name = 'Tier 1 Enterprise Technical Support' LIMIT 1;
    SELECT id INTO v_queue_sec FROM support_queues WHERE organization_id = v_org_id AND name = 'Enterprise Security & SSO' LIMIT 1;

    INSERT INTO support_tickets (
        ticket_number, organization_id, queue_id, subject, description,
        requester_email, requester_name, category, priority, status, assignee_id, sla_due_at, metadata
    )
    VALUES
        (
            4822, v_org_id, v_queue_tier1,
            'Webhook endpoint receiving HTTP 429 during bulk telemetry import',
            'Our nightly ETL job pushes 2,500 analytics events/sec and hits rate limiting after 60 seconds. Need burst header guidance.',
            'platform@heliosdata.io', 'Nadia Patel (Helios Data)', 'infrastructure', 'medium', 'waiting_customer', v_sneha_id,
            NOW() + INTERVAL '16 hours', '{"region": "us-west-2", "burstRps": 2500}'::jsonb
        ),
        (
            4788, v_org_id, v_queue_sec,
            'Export SOC2 compliance audit trail for Q3 tenant review',
            'Security team needs instructions and API endpoint format to export quarterly organization audit logs.',
            'compliance@fintechgrid.com', 'Marcus Vance (FintechGrid)', 'auth', 'low', 'resolved', v_alex_id,
            NOW() + INTERVAL '48 hours', '{"compliance": "SOC2"}'::jsonb
        )
    ON CONFLICT (organization_id, ticket_number) DO NOTHING;

    SELECT id INTO v_tkt_4818 FROM support_tickets WHERE organization_id = v_org_id AND ticket_number = 4818 LIMIT 1;
    SELECT id INTO v_tkt_4805 FROM support_tickets WHERE organization_id = v_org_id AND ticket_number = 4805 LIMIT 1;
    SELECT id INTO v_tkt_4822 FROM support_tickets WHERE organization_id = v_org_id AND ticket_number = 4822 LIMIT 1;

    IF v_tkt_4818 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = v_tkt_4818) THEN
        INSERT INTO ticket_comments (ticket_id, user_id, author_name, content, is_internal)
        VALUES
            (v_tkt_4818, v_sneha_id, 'Sneha Iyer', 'Reproduced missing add-on SKU filter in billing CSV exporter. Hotfix queued for today.', true),
            (v_tkt_4818, v_sneha_id, 'Sneha Iyer', 'Hi David — our billing engineering team located the missing line-item filter and will ship the corrected CSV export shortly.', false);
    END IF;

    IF v_tkt_4805 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = v_tkt_4805) THEN
        INSERT INTO ticket_comments (ticket_id, user_id, author_name, content, is_internal)
        VALUES
            (v_tkt_4805, v_maya_id, 'Maya Lin', 'Matched RUNBOOK-412. Terminated 3 idle-in-transaction reporting queries; EU-West replica lag dropped from 4.2s to 320ms.', true);
    END IF;

    IF v_tkt_4822 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = v_tkt_4822) THEN
        INSERT INTO ticket_comments (ticket_id, user_id, author_name, content, is_internal)
        VALUES
            (v_tkt_4822, v_sneha_id, 'Sneha Iyer', 'Shared batch ingestion docs (`POST /api/events` supports up to 100 events per payload) and awaiting confirmation from customer.', false);
    END IF;

    -- 4. 5th RAG Runbook
    IF NOT EXISTS (SELECT 1 FROM knowledge_documents WHERE organization_id = v_org_id AND title LIKE 'RUNBOOK-508:%') THEN
        INSERT INTO knowledge_documents (organization_id, title, source_type, content, status, chunk_count, metadata)
        VALUES (
            v_org_id,
            'RUNBOOK-508: Webhook Signature Verification & 429 Rate-Limit Recovery',
            'runbook',
            'When partners report HTTP 429 Too Many Requests on webhook ingress: 1. Inspect X-RateLimit-Remaining headers and client retry jitter. 2. Recommend batching analytics payloads up to 100 events per request. 3. Verify HMAC-SHA256 X-Flowmetrics-Signature timestamp skew is under 5 minutes.',
            'indexed', 1, '{"category": "api", "tags": ["webhook", "429", "rate-limit", "hmac"]}'::jsonb
        )
        RETURNING id INTO v_doc_5;

        IF v_doc_5 IS NOT NULL THEN
            INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, content, token_count, metadata)
            VALUES (
                v_org_id, v_doc_5, 0,
                'When partners report HTTP 429 Too Many Requests on webhook ingress: 1. Inspect X-RateLimit-Remaining headers and client retry jitter. 2. Recommend batching analytics payloads up to 100 events per request. 3. Verify HMAC-SHA256 X-Flowmetrics-Signature timestamp skew is under 5 minutes.',
                58, '{"keywords": ["webhook", "429", "rate-limit", "hmac", "batch"]}'::jsonb
            );
        END IF;
    END IF;

    -- 5. Add a Rejected Historical Approval + Ops Orchestrator Execution Trace (so Pending + Resolved tabs both shine)
    IF NOT EXISTS (SELECT 1 FROM agent_approvals WHERE organization_id = v_org_id AND status = 'rejected') THEN
        v_exec_ops := gen_random_uuid();
        INSERT INTO agent_executions (id, organization_id, agent_type, status, input, output, tokens_used, duration_ms, created_by, created_at)
        VALUES (
            v_exec_ops, v_org_id, 'ops_orchestrator', 'completed',
            '{"subject": "Auto-escalate all low-priority billing inquiries during Black Friday"}'::jsonb,
            '{"action": "human_rejected", "comment": "Billing FAQs should remain low priority under SLA P4."}'::jsonb,
            290, 410, v_maya_id, NOW() - INTERVAL '5 hours'
        );

        INSERT INTO agent_execution_steps (execution_id, step_number, state, description, input_data, output_data, duration_ms)
        VALUES
            (v_exec_ops, 1, 'planning', 'Formulated workload policy evaluation', '{}'::jsonb, '{"estimatedComplexity": "low"}'::jsonb, 110),
            (v_exec_ops, 2, 'retrieving_context', 'Checked billing SLA guidelines', '{}'::jsonb, '[{"document_title": "RUNBOOK-204"}]'::jsonb, 140),
            (v_exec_ops, 3, 'reasoning', 'Proposed global escalation rule; flagged for operator review', '{}'::jsonb, '{"requiresApproval": true}'::jsonb, 160);

        INSERT INTO agent_approvals (organization_id, execution_id, tool_name, proposed_action, payload, risk_level, status, reviewed_by, reviewer_comment, reviewed_at, created_at)
        VALUES (
            v_org_id, v_exec_ops, 'escalate_ticket_priority',
            'Escalate Ticket #4792 (Seat expansion inquiry) to CRITICAL SLA queue',
            '{"priority": "critical", "justification": "Requested by automated surge rule"}'::jsonb,
            'medium', 'rejected', v_maya_id, 'Billing seat questions stay P4 low priority; rejected false escalation.', NOW() - INTERVAL '4 hours 45 minutes', NOW() - INTERVAL '5 hours'
        );
    END IF;

    -- 6. Pending Member Invitations (populates Invitations section in /admin/members)
    INSERT INTO organization_invitations (organization_id, email, role_id, invited_by, token, status, expires_at)
    VALUES
        (v_org_id, 'elena.rostova@flowmetrics.io', 'support_agent', v_admin_id, 'inv-showcase-elena-2026', 'pending', NOW() + INTERVAL '48 hours'),
        (v_org_id, 'david.park@flowmetrics.io', 'team_member', v_maya_id, 'inv-showcase-david-2026', 'pending', NOW() + INTERVAL '36 hours')
    ON CONFLICT (token) DO NOTHING;

    -- 7. 4th Workflow Rule
    IF NOT EXISTS (SELECT 1 FROM workflow_rules WHERE organization_id = v_org_id AND name = 'Auto-Create SRE Task on P1 SLA Risk') THEN
        INSERT INTO workflow_rules (organization_id, name, description, trigger_event, conditions, actions, is_active)
        VALUES (
            v_org_id,
            'Auto-Create SRE Task on P1 SLA Risk',
            'Invokes Ops Orchestrator in shadow mode whenever a critical ticket approaches SLA breach.',
            'ticket.updated',
            '{"field": "priority", "operator": "equals", "value": "critical"}'::jsonb,
            '[{"action": "invoke_agent", "agentType": "ops_orchestrator", "shadowMode": true}]'::jsonb,
            true
        );
    END IF;
END $$;

INSERT INTO schema_migrations (name)
VALUES ('010_complete_running_software_demo')
ON CONFLICT (name) DO NOTHING;
