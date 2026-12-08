-- ==============================================================================
-- 009_project_sprints_tasks_showcase.sql
-- Populates sprints and Kanban tasks across MOBILE, MIGR, and PORTAL projects
-- so every project card, sprint board, and workload view shows realistic items.
-- ==============================================================================

DO $$
DECLARE
    v_org_id UUID;
    v_admin_id UUID;
    v_maya_id UUID;
    v_rohan_id UUID;
    v_sneha_id UUID;
    v_alex_id UUID;

    v_proj_mobile UUID;
    v_proj_migr UUID;
    v_proj_portal UUID;

    v_sprint_mobile UUID;
    v_sprint_migr UUID;
    v_sprint_portal UUID;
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

    SELECT id INTO v_proj_mobile FROM projects WHERE organization_id = v_org_id AND key = 'MOBILE' LIMIT 1;
    SELECT id INTO v_proj_migr FROM projects WHERE organization_id = v_org_id AND key = 'MIGR' LIMIT 1;
    SELECT id INTO v_proj_portal FROM projects WHERE organization_id = v_org_id AND key = 'PORTAL' LIMIT 1;

    -- 1. Mobile App v2.4 Sprints & Tasks
    IF v_proj_mobile IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM sprints WHERE project_id = v_proj_mobile) THEN
            INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
            VALUES (
                v_proj_mobile,
                'Mobile v2.4 RC1 Sprint',
                'Ship push-notification HITL approvals and offline queue sync.',
                CURRENT_DATE - INTERVAL '5 days',
                CURRENT_DATE + INTERVAL '9 days',
                'active'
            )
            RETURNING id INTO v_sprint_mobile;
        ELSE
            SELECT id INTO v_sprint_mobile FROM sprints WHERE project_id = v_proj_mobile LIMIT 1;
        END IF;

        INSERT INTO tasks (organization_id, project_id, sprint_id, task_number, title, description, status, priority, assignee_id, reporter_id, estimated_hours, actual_hours, due_date, labels)
        VALUES
            (v_org_id, v_proj_mobile, v_sprint_mobile, 201, 'Biometric FaceID gate for critical HITL approvals', 'Require TouchID/FaceID before authorizing critical escalation tools on iOS.', 'done', 'high', v_alex_id, v_admin_id, 10.0, 9.5, CURRENT_DATE - INTERVAL '2 days', '["mobile", "security"]'::jsonb),
            (v_org_id, v_proj_mobile, v_sprint_mobile, 202, 'Offline SQLite task cache & background sync', 'Queue Kanban status changes when engineer goes offline on transit.', 'done', 'medium', v_alex_id, v_maya_id, 8.0, 8.0, CURRENT_DATE - INTERVAL '1 day', '["mobile", "sync"]'::jsonb),
            (v_org_id, v_proj_mobile, v_sprint_mobile, 203, 'Push notification deep-link to ticket #4821 triage', 'Route APNs/FCM incident alerts directly to Ticket Details view.', 'in_review', 'high', v_sneha_id, v_rohan_id, 6.0, 5.0, CURRENT_DATE + INTERVAL '2 days', '["mobile", "alerts"]'::jsonb),
            (v_org_id, v_proj_mobile, v_sprint_mobile, 204, 'App Store & Play Console release checklist', 'Validate crash-free session telemetry > 99.8% across staging beta.', 'to_do', 'low', v_alex_id, v_alex_id, 4.0, 0.0, CURRENT_DATE + INTERVAL '6 days', '["release"]'::jsonb)
        ON CONFLICT (project_id, task_number) DO NOTHING;
    END IF;

    -- 2. Cloud Data Warehouse Migration Sprints & Tasks
    IF v_proj_migr IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM sprints WHERE project_id = v_proj_migr) THEN
            INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
            VALUES (
                v_proj_migr,
                'Neon pgvector Cutover Sprint',
                'Backfill 1536-dim embeddings and cut over read replicas with zero downtime.',
                CURRENT_DATE - INTERVAL '4 days',
                CURRENT_DATE + INTERVAL '10 days',
                'active'
            )
            RETURNING id INTO v_sprint_migr;
        ELSE
            SELECT id INTO v_sprint_migr FROM sprints WHERE project_id = v_proj_migr LIMIT 1;
        END IF;

        INSERT INTO tasks (organization_id, project_id, sprint_id, task_number, title, description, status, priority, assignee_id, reporter_id, estimated_hours, actual_hours, due_date, labels)
        VALUES
            (v_org_id, v_proj_migr, v_sprint_migr, 301, 'Backfill 1536-dim OpenAI embeddings for historical SOPs', 'Re-index existing knowledge_chunks rows into embedding_vec pgvector column.', 'done', 'high', v_maya_id, v_admin_id, 8.0, 7.0, CURRENT_DATE - INTERVAL '1 day', '["rag", "migration"]'::jsonb),
            (v_org_id, v_proj_migr, v_sprint_migr, 302, 'Diagnose EU-West read-replica WAL replication lag', 'Keep replica delay under 500ms during batch telemetry ingestion.', 'in_progress', 'critical', v_maya_id, v_rohan_id, 14.0, 8.0, CURRENT_DATE + INTERVAL '1 day', '["postgres", "sre"]'::jsonb),
            (v_org_id, v_proj_migr, v_sprint_migr, 303, 'Benchmark HNSW vs IVFFlat recall at ef_search=64', 'Measure top-3 runbook retrieval recall on 50 support queries.', 'to_do', 'medium', v_sneha_id, v_maya_id, 6.0, 0.0, CURRENT_DATE + INTERVAL '5 days', '["pgvector", "benchmark"]'::jsonb)
        ON CONFLICT (project_id, task_number) DO NOTHING;
    END IF;

    -- 3. Partner Self-Serve Portal Sprints & Tasks
    IF v_proj_portal IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM sprints WHERE project_id = v_proj_portal) THEN
            INSERT INTO sprints (project_id, name, goal, start_date, end_date, status)
            VALUES (
                v_proj_portal,
                'Partner SSO & Webhook Launch',
                'Unblock Okta SAML federation and publish partner webhook replay tool.',
                CURRENT_DATE - INTERVAL '3 days',
                CURRENT_DATE + INTERVAL '11 days',
                'active'
            )
            RETURNING id INTO v_sprint_portal;
        ELSE
            SELECT id INTO v_sprint_portal FROM sprints WHERE project_id = v_proj_portal LIMIT 1;
        END IF;

        INSERT INTO tasks (organization_id, project_id, sprint_id, task_number, title, description, status, priority, assignee_id, reporter_id, estimated_hours, actual_hours, due_date, labels)
        VALUES
            (v_org_id, v_proj_portal, v_sprint_portal, 401, 'Fix Okta SAML NotBefore assertion clock-skew validation', 'Allow +/- 300s clock skew to resolve 401 login loops for invited partners.', 'in_progress', 'critical', v_rohan_id, v_rohan_id, 10.0, 6.0, CURRENT_DATE + INTERVAL '1 day', '["sso", "auth"]'::jsonb),
            (v_org_id, v_proj_portal, v_sprint_portal, 402, 'Add HMAC-SHA256 signature tester to Partner Webhook UI', 'Let partner admins replay failed webhook payloads in sandbox mode.', 'to_do', 'medium', v_sneha_id, v_alex_id, 8.0, 0.0, CURRENT_DATE + INTERVAL '6 days', '["webhooks", "portal"]'::jsonb),
            (v_org_id, v_proj_portal, v_sprint_portal, 403, 'Provision self-serve API key rotation controls', 'Support dual active keys with 24h overlap grace period.', 'done', 'high', v_admin_id, v_maya_id, 6.0, 6.0, CURRENT_DATE - INTERVAL '2 days', '["security", "portal"]'::jsonb)
        ON CONFLICT (project_id, task_number) DO NOTHING;
    END IF;
END $$;

INSERT INTO schema_migrations (name)
VALUES ('009_project_sprints_tasks_showcase')
ON CONFLICT (name) DO NOTHING;
