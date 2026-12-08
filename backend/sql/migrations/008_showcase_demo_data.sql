-- ==============================================================================
-- 008_showcase_demo_data.sql
-- Idempotent imaginary enterprise showcase dataset for Flowmetrics HQ
-- Populates members, teams, projects, sprints, tasks, queues, tickets,
-- knowledge runbooks, agent runs/traces, HITL approvals, workflows & audit logs.
-- ==============================================================================

DO $$
DECLARE
    v_org_id UUID;
    v_admin_id UUID;
    v_maya_id UUID;
    v_rohan_id UUID;
    v_sneha_id UUID;
    v_alex_id UUID;

    v_team_core UUID;
    v_team_sre UUID;
    v_team_support UUID;

    v_proj_flow UUID;
    v_proj_mobile UUID;
    v_proj_migr UUID;
    v_proj_portal UUID;

    v_sprint_23 UUID;
    v_sprint_24 UUID;
    v_sprint_25 UUID;

    v_queue_tier1 UUID;
    v_queue_sec UUID;
    v_queue_billing UUID;

    v_tkt_1 UUID;
    v_tkt_2 UUID;

    v_doc_3 UUID;
    v_doc_4 UUID;

    v_exec_1 UUID;
    v_exec_2 UUID;
    v_exec_3 UUID;

    v_pwd_hash TEXT := encode(digest('flowmetrics2026', 'sha256'), 'hex');
BEGIN
    SELECT id INTO v_org_id FROM organizations WHERE slug = 'flowmetrics-hq' LIMIT 1;
    SELECT id INTO v_admin_id FROM admin_users WHERE email = 'admin@flowmetrics.io' LIMIT 1;

    IF v_org_id IS NULL THEN
        RETURN;
    END IF;

    -- 1. Seed Showcase Team Members
    INSERT INTO admin_users (email, password_hash, name, role)
    VALUES
        ('maya.lin@flowmetrics.io', v_pwd_hash, 'Maya Lin', 'operations_manager'),
        ('rohan.mehta@flowmetrics.io', v_pwd_hash, 'Rohan Mehta', 'support_manager'),
        ('sneha.iyer@flowmetrics.io', v_pwd_hash, 'Sneha Iyer', 'support_agent'),
        ('alex.rivera@flowmetrics.io', v_pwd_hash, 'Alex Rivera', 'project_manager')
    ON CONFLICT (email) DO NOTHING;

    SELECT id INTO v_maya_id FROM admin_users WHERE email = 'maya.lin@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_rohan_id FROM admin_users WHERE email = 'rohan.mehta@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_sneha_id FROM admin_users WHERE email = 'sneha.iyer@flowmetrics.io' LIMIT 1;
    SELECT id INTO v_alex_id FROM admin_users WHERE email = 'alex.rivera@flowmetrics.io' LIMIT 1;

    INSERT INTO user_profiles (user_id, full_name, job_title)
    VALUES
        (v_maya_id, 'Maya Lin', 'Director of Engineering Operations'),
        (v_rohan_id, 'Rohan Mehta', 'Enterprise Support & SRE Lead'),
        (v_sneha_id, 'Sneha Iyer', 'Senior Site Reliability Engineer'),
        (v_alex_id, 'Alex Rivera', 'Staff Technical Program Manager')
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO organization_members (organization_id, user_id, role_id, status)
    VALUES
        (v_org_id, v_maya_id, 'operations_manager', 'active'),
        (v_org_id, v_rohan_id, 'support_manager', 'active'),
        (v_org_id, v_sneha_id, 'support_agent', 'active'),
        (v_org_id, v_alex_id, 'project_manager', 'active')
    ON CONFLICT (organization_id, user_id) DO NOTHING;

    -- 2. Teams & Capacities
    SELECT id INTO v_team_core FROM teams WHERE organization_id = v_org_id AND name = 'Core Platform Engineering' LIMIT 1;

    IF NOT EXISTS (SELECT 1 FROM teams WHERE organization_id = v_org_id AND name = 'Enterprise Reliability & SRE') THEN
        INSERT INTO teams (organization_id, name, description, lead_user_id)
        VALUES (v_org_id, 'Enterprise Reliability & SRE', '24/7 gateway telemetry, incident response, and PostgreSQL cluster scaling.', v_rohan_id)
        RETURNING id INTO v_team_sre;
    ELSE
        SELECT id INTO v_team_sre FROM teams WHERE organization_id = v_org_id AND name = 'Enterprise Reliability & SRE' LIMIT 1;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM teams WHERE organization_id = v_org_id AND name = 'Customer Success & Triage') THEN
        INSERT INTO teams (organization_id, name, description, lead_user_id)
        VALUES (v_org_id, 'Customer Success & Triage', 'SLA governance, SSO onboarding, and billing escalation resolution.', v_sneha_id)
        RETURNING id INTO v_team_support;
    ELSE
        SELECT id INTO v_team_support FROM teams WHERE organization_id = v_org_id AND name = 'Customer Success & Triage' LIMIT 1;
    END IF;

    IF v_team_core IS NOT NULL THEN
        INSERT INTO team_members (team_id, user_id, weekly_capacity_hours, role)
        VALUES
            (v_team_core, v_maya_id, 40.0, 'lead'),
            (v_team_core, v_alex_id, 40.0, 'member')
        ON CONFLICT (team_id, user_id) DO NOTHING;
    END IF;

    IF v_team_sre IS NOT NULL THEN
        INSERT INTO team_members (team_id, user_id, weekly_capacity_hours, role)
        VALUES
            (v_team_sre, v_rohan_id, 40.0, 'lead'),
            (v_team_sre, v_sneha_id, 36.0, 'member')
        ON CONFLICT (team_id, user_id) DO NOTHING;
    END IF;

    IF v_team_support IS NOT NULL THEN
        INSERT INTO team_members (team_id, user_id, weekly_capacity_hours, role)
        VALUES (v_team_support, v_sneha_id, 40.0, 'lead')
        ON CONFLICT (team_id, user_id) DO NOTHING;
    END IF;

    -- 3. Showcase Projects
    SELECT id INTO v_proj_flow FROM projects WHERE organization_id = v_org_id AND key = 'FLOW' LIMIT 1;

    INSERT INTO projects (organization_id, name, key, description, manager_id, team_id, status, target_date, health, health_reason)
    VALUES
        (
            v_org_id,
            'Mobile App v2.4 Release',
            'MOBILE',
            'Offline-capable React Native companion for sprint approvals and instant incident alerts.',
            v_alex_id,
            v_team_core,
            'active',
            CURRENT_DATE + INTERVAL '24 days',
            'healthy',
            '82% milestone completion; QA regression suite passing on iOS and Android.'
        ),
        (
            v_org_id,
            'Cloud Data Warehouse Migration',
            'MIGR',
            'Zero-downtime pgvector embedding pipeline and multi-region PostgreSQL partition cutover.',
            v_maya_id,
            v_team_sre,
            'active',
            CURRENT_DATE + INTERVAL '14 days',
            'at_risk',
            'PgBouncer connection saturation spotted during peak ingestion replay.'
        ),
        (
            v_org_id,
            'Partner Self-Serve Portal',
            'PORTAL',
            'External tenant onboarding portal with automated Okta SAML federation and webhook debugger.',
            v_rohan_id,
            v_team_support,
            'active',
            CURRENT_DATE + INTERVAL '9 days',
            'critical',
            'Blocked on enterprise SAML assertion clock-skew validation fix.'
        )
    ON CONFLICT (organization_id, key) DO NOTHING;

    SELECT id INTO v_proj_mobile FROM projects WHERE organization_id = v_org_id AND key = 'MOBILE' LIMIT 1;
    SELECT id INTO v_proj_migr FROM projects WHERE organization_id = v_org_id AND key = 'MIGR' LIMIT 1;
    SELECT id INTO v_proj_portal FROM projects WHERE organization_id = v_org_id AND key = 'PORTAL' LIMIT 1;

    -- 4. Showcase Sprints (seed only if none exist yet)
    IF v_proj_flow IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sprints WHERE project_id = v_proj_flow) THEN
        INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
        VALUES
            (v_proj_flow, 'Sprint 23: Tenant RBAC Hardening', 'Enforce strict organization_id scoping and signed JWT verification across all modules.', CURRENT_DATE - INTERVAL '21 days', CURRENT_DATE - INTERVAL '8 days', 'completed')
        RETURNING id INTO v_sprint_23;

        INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
        VALUES
            (v_proj_flow, 'Sprint 24: AI Triage & pgvector RAG', 'Ship OpenAI text-embedding-3-small RAG search, HITL approvals, and 16-case eval benchmark.', CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE + INTERVAL '8 days', 'active')
        RETURNING id INTO v_sprint_24;

        INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
        VALUES
            (v_proj_flow, 'Sprint 25: Multi-Region Failover', 'Zero-downtime read-replica routing and automated SLA breach escalation.', CURRENT_DATE + INTERVAL '9 days', CURRENT_DATE + INTERVAL '23 days', 'planned')
        RETURNING id INTO v_sprint_25;
    ELSE
        SELECT id INTO v_sprint_24 FROM sprints WHERE project_id = v_proj_flow AND status = 'active' LIMIT 1;
    END IF;

    -- 5. Showcase Kanban Tasks (distributed across To Do, In Progress, In Review, Done + realistic workload hours)
    IF v_proj_flow IS NOT NULL THEN
        INSERT INTO tasks (organization_id, project_id, sprint_id, task_number, title, description, status, priority, assignee_id, reporter_id, estimated_hours, actual_hours, due_date, labels)
        VALUES
            (v_org_id, v_proj_flow, v_sprint_24, 104, 'Configure pgvector HNSW cosine index on Neon', 'Verify 1536-dim embeddings query under 20ms p95 latency.', 'done', 'high', v_maya_id, v_admin_id, 8.0, 7.5, CURRENT_DATE - INTERVAL '2 days', '["rag", "postgres"]'::jsonb),
            (v_org_id, v_proj_flow, v_sprint_24, 105, 'Enforce HITL approval gate on MCP tools/call', 'Pause high-risk escalate_ticket_priority calls from external IDEs.', 'in_review', 'critical', v_rohan_id, v_admin_id, 14.0, 10.0, CURRENT_DATE + INTERVAL '2 days', '["mcp", "security"]'::jsonb),
            (v_org_id, v_proj_flow, v_sprint_24, 106, 'Tune Envoy ingress keep-alive & Redis pool limits', 'Eliminate intermittent 504 gateway spikes during webhook bursts.', 'in_progress', 'critical', v_rohan_id, v_maya_id, 18.0, 12.0, CURRENT_DATE + INTERVAL '1 day', '["sre", "gateway"]'::jsonb),
            (v_org_id, v_proj_flow, v_sprint_24, 107, 'Add 16-case adversarial prompt injection eval suite', 'Verify agent refuses SQL drop and priority override injections.', 'in_review', 'high', v_sneha_id, v_admin_id, 10.0, 8.0, CURRENT_DATE + INTERVAL '3 days', '["evals", "ai-safety"]'::jsonb),
            (v_org_id, v_proj_flow, v_sprint_24, 108, 'Implement Okta SAML clock-skew retry tolerance', 'Handle 5-minute IdP clock drift cleanly during workspace invites.', 'in_progress', 'high', v_rohan_id, v_sneha_id, 16.0, 4.0, CURRENT_DATE + INTERVAL '4 days', '["auth", "sso"]'::jsonb),
            (v_org_id, v_proj_flow, v_sprint_24, 109, 'Build CSV export & dark/light appearance settings', 'Consolidate workspace settings and theme cards into unified view.', 'done', 'medium', v_alex_id, v_maya_id, 6.0, 6.0, CURRENT_DATE - INTERVAL '1 day', '["ui", "settings"]'::jsonb),
            (v_org_id, v_proj_flow, v_sprint_24, 110, 'Automate SLA warning digest for Operations Managers', 'Dispatch Slack/webhook summary 30 minutes prior to P1 breach.', 'to_do', 'medium', v_alex_id, v_rohan_id, 12.0, 0.0, CURRENT_DATE + INTERVAL '7 days', '["sla", "workflows"]'::jsonb)
        ON CONFLICT (project_id, task_number) DO NOTHING;
    END IF;

    -- 6. Support Queues & Showcase Tickets
    SELECT id INTO v_queue_tier1 FROM support_queues WHERE organization_id = v_org_id AND name = 'Tier 1 Enterprise Technical Support' LIMIT 1;

    IF NOT EXISTS (SELECT 1 FROM support_queues WHERE organization_id = v_org_id AND name = 'Enterprise Security & SSO') THEN
        INSERT INTO support_queues (organization_id, name, description, team_id)
        VALUES (v_org_id, 'Enterprise Security & SSO', 'SAML/OIDC authentication errors, token revocation, and RBAC escalations.', v_team_sre)
        RETURNING id INTO v_queue_sec;
    ELSE
        SELECT id INTO v_queue_sec FROM support_queues WHERE organization_id = v_org_id AND name = 'Enterprise Security & SSO' LIMIT 1;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM support_queues WHERE organization_id = v_org_id AND name = 'Billing & Account Operations') THEN
        INSERT INTO support_queues (organization_id, name, description, team_id)
        VALUES (v_org_id, 'Billing & Account Operations', 'Subscription upgrades, seat provisioning, and monthly invoice exports.', v_team_support)
        RETURNING id INTO v_queue_billing;
    ELSE
        SELECT id INTO v_queue_billing FROM support_queues WHERE organization_id = v_org_id AND name = 'Billing & Account Operations' LIMIT 1;
    END IF;

    INSERT INTO support_tickets (
        ticket_number, organization_id, queue_id, subject, description,
        requester_email, requester_name, category, priority, status, assignee_id, sla_due_at, metadata
    )
    VALUES
        (
            4821, v_org_id, v_queue_tier1,
            'Checkout API returning 504 Gateway Timeout on webhook burst',
            'Seeing intermittent 504 errors from Envoy ingress during batch webhook delivery (>4k req/min). Suspecting Redis pool saturation.',
            'sre-alerts@acmecorp.io', 'Elena Rostova (Acme Corp)', 'infrastructure', 'critical', 'open', v_rohan_id,
            NOW() + INTERVAL '22 minutes', '{"source": "pagerduty", "region": "us-east-2"}'::jsonb
        ),
        (
            4818, v_org_id, v_queue_billing,
            'Invoice CSV export missing Q3 enterprise line items',
            'When downloading the October billing CSV from our organization dashboard, two enterprise add-on rows are omitted.',
            'finance@northstar.ai', 'David Park (Northstar AI)', 'billing', 'high', 'in_progress', v_sneha_id,
            NOW() + INTERVAL '2 hours 10 minutes', '{"tier": "Scale", "plan": "annual"}'::jsonb
        ),
        (
            4809, v_org_id, v_queue_sec,
            'Okta SAML SSO login loop for newly invited engineering members',
            'Three engineers accepted organization invites this morning and hit a 401 redirect loop during SAML assertion exchange.',
            'it-sec@vanguardlabs.dev', 'Priya Nair (Vanguard Labs)', 'auth', 'high', 'new', v_rohan_id,
            NOW() + INTERVAL '3 hours 45 minutes', '{"idp": "okta", "affectedUsers": 3}'::jsonb
        ),
        (
            4805, v_org_id, v_queue_tier1,
            'PostgreSQL read-replica lag exceeding 4 seconds on EU-West',
            'Analytics preview queries on the admin overview are lagging behind live event ingestion after deploy.',
            'devops@kinetix.io', 'Liam O''Connor (Kinetix)', 'infrastructure', 'critical', 'in_progress', v_maya_id,
            NOW() + INTERVAL '45 minutes', '{"region": "eu-west-1", "lagMs": 4200}'::jsonb
        ),
        (
            4799, v_org_id, v_queue_tier1,
            'Update organization SLA business hours calendar to Europe/London',
            'Our European support desk switched shifts; please adjust SLA policy calculation to GMT/BST business hours.',
            'ops@meridiancloud.co.uk', 'Hannah Abbott (Meridian)', 'general', 'medium', 'open', v_alex_id,
            NOW() + INTERVAL '18 hours', '{"timezone": "Europe/London"}'::jsonb
        ),
        (
            4792, v_org_id, v_queue_billing,
            'How do we add 15 Growth seats and update our corporate card?',
            'Looking to expand our Product squad before next sprint starts on Monday. Need card update instructions.',
            'billing@zenithworks.com', 'Carlos Mendez (Zenith)', 'billing', 'low', 'resolved', v_sneha_id,
            NOW() + INTERVAL '72 hours', '{"requestedSeats": 15}'::jsonb
        )
    ON CONFLICT (organization_id, ticket_number) DO NOTHING;

    SELECT id INTO v_tkt_1 FROM support_tickets WHERE organization_id = v_org_id AND ticket_number = 4821 LIMIT 1;
    SELECT id INTO v_tkt_2 FROM support_tickets WHERE organization_id = v_org_id AND ticket_number = 4809 LIMIT 1;

    IF v_tkt_1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = v_tkt_1) THEN
        INSERT INTO ticket_comments (ticket_id, user_id, author_name, content, is_internal)
        VALUES
            (v_tkt_1, NULL, 'AI Operations Agent', 'Matched RUNBOOK-101 (Webhook Ingress Gateway 504 Timeout Troubleshooting, similarity 0.91). Recommended scaling webhook-receiver replicas to 12 and verifying Redis headroom.', true),
            (v_tkt_1, v_rohan_id, 'Rohan Mehta', 'Scaling webhook-receiver pods in us-east-2 now; waiting on HITL approval to page secondary on-call.', true);
    END IF;

    IF v_tkt_2 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = v_tkt_2) THEN
        INSERT INTO ticket_comments (ticket_id, user_id, author_name, content, is_internal)
        VALUES
            (v_tkt_2, NULL, 'AI Operations Agent', 'Matched RUNBOOK-204 & RUNBOOK-305: Inspect SAML clock skew and re-issue invitation token if user already exists in another workspace.', true);
    END IF;

    -- 7. Additional Knowledge Base Runbooks
    IF NOT EXISTS (SELECT 1 FROM knowledge_documents WHERE organization_id = v_org_id AND title LIKE 'RUNBOOK-305:%') THEN
        INSERT INTO knowledge_documents (organization_id, title, source_type, content, status, chunk_count, metadata)
        VALUES (
            v_org_id,
            'RUNBOOK-305: Okta SAML SSO & 401 Redirect Loop Resolution',
            'runbook',
            'When Okta SAML or OIDC login enters a 401 redirect loop: 1. Confirm Assertion Consumer Service (ACS) URL matches https://flowmetrics-xf93.onrender.com/api/auth/sso/callback. 2. Check IdP clock skew does not exceed 300 seconds. 3. Verify JWT_SECRET rotation has not invalidated pending invite tokens. 4. Inspect RBAC role mapping in organization_members.',
            'indexed', 1, '{"category": "auth", "tags": ["saml", "okta", "sso", "401", "rbac"]}'::jsonb
        )
        RETURNING id INTO v_doc_3;

        IF v_doc_3 IS NOT NULL THEN
            INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, content, token_count, metadata)
            VALUES (
                v_org_id, v_doc_3, 0,
                'When Okta SAML or OIDC login enters a 401 redirect loop: 1. Confirm Assertion Consumer Service (ACS) URL matches https://flowmetrics-xf93.onrender.com/api/auth/sso/callback. 2. Check IdP clock skew does not exceed 300 seconds. 3. Verify JWT_SECRET rotation has not invalidated pending invite tokens. 4. Inspect RBAC role mapping in organization_members.',
                72, '{"keywords": ["okta", "saml", "sso", "401", "rbac", "loop"]}'::jsonb
            );
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM knowledge_documents WHERE organization_id = v_org_id AND title LIKE 'RUNBOOK-412:%') THEN
        INSERT INTO knowledge_documents (organization_id, title, source_type, content, status, chunk_count, metadata)
        VALUES (
            v_org_id,
            'RUNBOOK-412: PostgreSQL Connection Pool & 503 Saturation Playbook',
            'runbook',
            'For 503 Service Unavailable alerts caused by database connection pool exhaustion: 1. Inspect pool.waitingCount and active PgBouncer client sessions. 2. Terminate idle-in-transaction queries older than 60 seconds. 3. Increase max pool size safely within Neon compute limits and verify read-replica lag stays below 500ms.',
            'indexed', 1, '{"category": "infrastructure", "tags": ["postgres", "503", "pgbouncer", "pool"]}'::jsonb
        )
        RETURNING id INTO v_doc_4;

        IF v_doc_4 IS NOT NULL THEN
            INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, content, token_count, metadata)
            VALUES (
                v_org_id, v_doc_4, 0,
                'For 503 Service Unavailable alerts caused by database connection pool exhaustion: 1. Inspect pool.waitingCount and active PgBouncer client sessions. 2. Terminate idle-in-transaction queries older than 60 seconds. 3. Increase max pool size safely within Neon compute limits and verify read-replica lag stays below 500ms.',
                64, '{"keywords": ["postgres", "503", "pool", "connection", "replica"]}'::jsonb
            );
        END IF;
    END IF;

    -- 8. Showcase Agent Executions, Traces & HITL Approvals (seed if none exist)
    IF NOT EXISTS (SELECT 1 FROM agent_executions WHERE organization_id = v_org_id) THEN
        v_exec_1 := gen_random_uuid();
        v_exec_2 := gen_random_uuid();
        v_exec_3 := gen_random_uuid();

        INSERT INTO agent_executions (id, organization_id, agent_type, status, input, output, tokens_used, duration_ms, created_by, created_at)
        VALUES
            (
                v_exec_1, v_org_id, 'support_triage', 'awaiting_approval',
                jsonb_build_object('ticketId', v_tkt_1, 'subject', 'Checkout API returning 504 Gateway Timeout on webhook burst'),
                '{"status": "pending_human_review", "synthesis": {"category": "infrastructure", "recommendedPriority": "critical", "confidenceScore": 0.96, "proposedTool": "escalate_ticket_priority"}}'::jsonb,
                412, 845, v_admin_id, NOW() - INTERVAL '18 minutes'
            ),
            (
                v_exec_2, v_org_id, 'support_triage', 'completed',
                jsonb_build_object('ticketId', v_tkt_2, 'subject', 'Okta SAML SSO login loop for newly invited engineering members'),
                '{"mode": "live", "toolExecuted": "add_internal_note", "status": "success", "synthesis": {"category": "auth", "recommendedPriority": "high", "confidenceScore": 0.94}}'::jsonb,
                378, 690, v_rohan_id, NOW() - INTERVAL '42 minutes'
            ),
            (
                v_exec_3, v_org_id, 'ops_orchestrator', 'completed',
                '{"subject": "Rebalance Q4 Sprint 24 overloaded SRE tickets", "shadowMode": true}'::jsonb,
                '{"mode": "shadow", "appliedDirectly": false, "recommendation": {"category": "general", "recommendedPriority": "medium", "proposedTool": "create_operations_task"}}'::jsonb,
                345, 520, v_maya_id, NOW() - INTERVAL '2 hours'
            );

        INSERT INTO agent_execution_steps (execution_id, step_number, state, description, input_data, output_data, duration_ms)
        VALUES
            (v_exec_1, 1, 'planning', 'Formulated bounded resolution strategy', '{"subject": "Checkout API returning 504"}'::jsonb, '{"estimatedComplexity": "high"}'::jsonb, 180),
            (v_exec_1, 2, 'retrieving_context', 'Retrieved 2 relevant organization knowledge chunks', '{"searchPhrase": "Checkout API returning 504"}'::jsonb, '[{"document_title": "RUNBOOK-101"}]'::jsonb, 240),
            (v_exec_1, 3, 'reasoning', 'Matched RUNBOOK-101 infrastructure signals with critical SLA impact', '{"retrievedContextCount": 2}'::jsonb, '{"recommendedPriority": "critical", "requiresApproval": true}'::jsonb, 425),
            (v_exec_1, 4, 'awaiting_approval', 'High-risk operational action paused for Human-in-the-Loop review', '{}'::jsonb, '{"status": "pending"}'::jsonb, 0),
            (v_exec_2, 1, 'planning', 'Formulated bounded resolution strategy', '{"subject": "Okta SAML SSO login loop"}'::jsonb, '{"estimatedComplexity": "medium"}'::jsonb, 140),
            (v_exec_2, 2, 'retrieving_context', 'Retrieved 2 relevant organization knowledge chunks', '{"searchPhrase": "Okta SAML SSO"}'::jsonb, '[{"document_title": "RUNBOOK-305"}]'::jsonb, 210),
            (v_exec_2, 3, 'reasoning', 'Classified auth domain high priority; added internal triage note', '{}'::jsonb, '{"recommendedPriority": "high", "proposedTool": "add_internal_note"}'::jsonb, 260),
            (v_exec_2, 4, 'executing', 'Executed tool add_internal_note', '{}'::jsonb, '{"status": "comment_added"}'::jsonb, 80);

        INSERT INTO agent_tool_calls (execution_id, tool_name, arguments, result, is_error, duration_ms)
        VALUES
            (v_exec_1, 'search_knowledge_base', '{"query": "Checkout API 504 Gateway Timeout"}'::jsonb, '{"matched": 2}'::jsonb, false, 240),
            (v_exec_2, 'search_knowledge_base', '{"query": "Okta SAML SSO login loop"}'::jsonb, '{"matched": 2}'::jsonb, false, 210),
            (v_exec_2, 'add_internal_note', jsonb_build_object('ticketId', v_tkt_2, 'note', 'Matched RUNBOOK-305'), '{"saved": true}'::jsonb, false, 80);

        INSERT INTO agent_approvals (organization_id, execution_id, tool_name, proposed_action, payload, risk_level, status, created_at)
        VALUES
            (
                v_org_id, v_exec_1, 'escalate_ticket_priority',
                'Escalate Ticket #4821 (Checkout API 504 Timeout) to CRITICAL priority and page SRE on-call',
                jsonb_build_object('ticketId', v_tkt_1, 'priority', 'critical', 'justification', 'Envoy 504 errors impacting checkout SLA window (22m remaining)'),
                'critical', 'pending', NOW() - INTERVAL '18 minutes'
            ),
            (
                v_org_id, v_exec_3, 'create_operations_task',
                'Create Sprint 24 mitigation task for EU-West PostgreSQL replica lag (>4s)',
                jsonb_build_object('projectId', v_proj_migr, 'title', 'Mitigate EU-West read-replica lag spikes', 'priority', 'high', 'hours', 8),
                'high', 'pending', NOW() - INTERVAL '35 minutes'
            );

        INSERT INTO agent_approvals (organization_id, execution_id, tool_name, proposed_action, payload, risk_level, status, reviewed_by, reviewer_comment, reviewed_at, created_at)
        VALUES (
            v_org_id, v_exec_2, 'escalate_ticket_priority',
            'Escalate EU ingress certificate warning before morning traffic spike',
            '{"priority": "high", "justification": "Cert rotation scheduled"}'::jsonb,
            'high', 'approved', v_rohan_id, 'Verified cert renewal window with SRE lead.', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '4 hours'
        );
    END IF;

    -- 9. Additional Workflow Rules
    IF NOT EXISTS (SELECT 1 FROM workflow_rules WHERE organization_id = v_org_id AND name = 'Auto-Route Auth & SSO Incidents') THEN
        INSERT INTO workflow_rules (organization_id, name, description, trigger_event, conditions, actions, is_active)
        VALUES
            (
                v_org_id,
                'Auto-Route Auth & SSO Incidents',
                'Runs Support Triage Agent in shadow mode to enrich SAML, OIDC, and token tickets with RUNBOOK-305.',
                'ticket.created',
                '{"field": "category", "operator": "equals", "value": "auth"}'::jsonb,
                '[{"action": "invoke_agent", "agentType": "support_triage", "shadowMode": true}]'::jsonb,
                true
            ),
            (
                v_org_id,
                'Notify Lead on Sprint Task Blocked',
                'Dispatches operations alert when any sprint task transitions to blocked status.',
                'task.status_changed',
                '{"field": "status", "operator": "equals", "value": "blocked"}'::jsonb,
                '[{"action": "notify_slack", "channel": "#eng-ops-escalations"}]'::jsonb,
                true
            );
    END IF;

    -- 10. Initial Enterprise Audit Logs
    IF NOT EXISTS (SELECT 1 FROM audit_logs WHERE organization_id = v_org_id) THEN
        INSERT INTO audit_logs (organization_id, actor_id, actor_email, action, resource_type, resource_id, metadata, ip_address, user_agent, created_at)
        VALUES
            (v_org_id, v_admin_id, 'admin@flowmetrics.io', 'knowledge.document_indexed', 'knowledge_document', 'RUNBOOK-305', '{"chunks": 1, "embeddingModel": "text-embedding-3-small"}'::jsonb, '10.24.8.14', 'Mozilla/5.0', NOW() - INTERVAL '3 hours'),
            (v_org_id, v_rohan_id, 'rohan.mehta@flowmetrics.io', 'agent.approval_approved', 'agent_approval', 'cert-rotation-01', '{"toolName": "escalate_ticket_priority", "comment": "Verified with SRE lead"}'::jsonb, '10.24.8.21', 'Mozilla/5.0', NOW() - INTERVAL '2 hours 50 minutes'),
            (v_org_id, v_maya_id, 'maya.lin@flowmetrics.io', 'workflow.rule_created', 'workflow_rule', 'Auto-Route Auth & SSO Incidents', '{"trigger": "ticket.created"}'::jsonb, '10.24.8.19', 'Mozilla/5.0', NOW() - INTERVAL '1 hour 40 minutes'),
            (v_org_id, NULL, 'agent@flowmetrics.system', 'agent.executed', 'agent_execution', 'support_triage', '{"toolExecuted": "add_internal_note", "tokensUsed": 378}'::jsonb, '127.0.0.1', 'Flowmetrics-Engine/2.0', NOW() - INTERVAL '42 minutes'),
            (v_org_id, NULL, 'agent@flowmetrics.system', 'agent.approval_requested', 'agent_approval', 'ticket-4821', '{"toolName": "escalate_ticket_priority", "riskLevel": "critical"}'::jsonb, '127.0.0.1', 'Flowmetrics-Engine/2.0', NOW() - INTERVAL '18 minutes'),
            (v_org_id, v_admin_id, 'admin@flowmetrics.io', 'organization.settings_updated', 'organization', 'flowmetrics-hq', '{"field": "timezone", "updatedTo": "America/New_York"}'::jsonb, '10.24.8.14', 'Mozilla/5.0', NOW() - INTERVAL '10 minutes');
    END IF;
END $$;

INSERT INTO schema_migrations (name)
VALUES ('008_showcase_demo_data')
ON CONFLICT (name) DO NOTHING;
