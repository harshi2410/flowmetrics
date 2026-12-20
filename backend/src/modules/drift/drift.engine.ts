import type {
  DriftCandidate,
  DriftEvaluationSnapshot,
  EvidenceRef,
  RelatedEntityRef,
} from "./drift.types.js";

/**
 * Pure, explainable rule-based drift evaluation engine.
 * Evaluates 6 operational scenarios without inventing unsupported findings.
 */
export function evaluateDriftRules(
  snapshot: DriftEvaluationSnapshot,
  now: Date = new Date()
): DriftCandidate[] {
  const candidates: DriftCandidate[] = [];

  const projectMap = new Map(snapshot.projects.map((p) => [p.id, p]));
  const taskMap = new Map(snapshot.tasks.map((t) => [t.id, t]));
  const recordMap = new Map(snapshot.records.map((r) => [r.id, r]));

  const relationsByEntity = new Map<string, typeof snapshot.relationships>();
  const addRel = (key: string, rel: (typeof snapshot.relationships)[number]) => {
    const list = relationsByEntity.get(key) || [];
    list.push(rel);
    relationsByEntity.set(key, list);
  };

  for (const rel of snapshot.relationships) {
    addRel(`${rel.from_type}:${rel.from_id}`, rel);
    addRel(`${rel.to_type}:${rel.to_id}`, rel);
  }

  for (const c of snapshot.commitments) {
    // Only evaluate confirmed commitments, decisions, and requirements
    if (c.status !== "confirmed") continue;

    const cRels = relationsByEntity.get(`commitment:${c.id}`) || [];
    const linkedProject = c.project_id ? projectMap.get(c.project_id) : undefined;
    const directTask = c.task_id ? taskMap.get(c.task_id) : undefined;
    const trackedTaskIds = cRels
      .filter((r) => r.relation_type === "tracks" && (r.from_type === "task" || r.to_type === "task"))
      .map((r) => (r.from_type === "task" ? r.from_id : r.to_id));
    const linkedTasks = [
      ...(directTask ? [directTask] : []),
      ...trackedTaskIds.map((tid) => taskMap.get(tid)).filter((t): t is NonNullable<typeof t> => Boolean(t)),
    ];
    const uniqueLinkedTasks = Array.from(new Map(linkedTasks.map((t) => [t.id, t])).values());

    const baseEntities: RelatedEntityRef[] = [
      { type: c.kind, id: c.id, label: c.title },
    ];
    if (linkedProject) {
      baseEntities.push({
        type: "project",
        id: linkedProject.id,
        label: `[${linkedProject.key}] ${linkedProject.name}`,
      });
    }
    for (const t of uniqueLinkedTasks) {
      baseEntities.push({ type: "task", id: t.id, label: `#${t.task_number} ${t.title}` });
    }

    const baseEvidence: EvidenceRef[] = [];
    if (c.source_record_id) {
      const rec = recordMap.get(c.source_record_id);
      if (rec) {
        baseEvidence.push({
          sourceSystem: rec.source_system,
          recordId: rec.id,
          excerpt: c.evidence_excerpt || rec.title,
          url: rec.source_url,
        });
      }
    } else if (c.evidence_excerpt) {
      baseEvidence.push({
        sourceSystem: c.source_reference || "commitment_record",
        recordId: null,
        excerpt: c.evidence_excerpt,
      });
    }

    // ------------------------------------------------------------------
    // SCENARIO 1: Confirmed commitment has no tracked task or execution
    // ------------------------------------------------------------------
    if (c.kind === "commitment" && uniqueLinkedTasks.length === 0) {
      candidates.push({
        dedupeKey: `commitment_untracked:${c.id}`,
        findingType: "commitment_untracked",
        classification: linkedProject || c.owner_label ? "confirmed_drift" : "potential_drift",
        severity: c.deadline ? "high" : "medium",
        title: `Untracked commitment: ${c.title}`,
        explanation:
          "A confirmed commitment has no linked task or tracked execution edge in the workspace. Without a tracked owner or execution item, delivery risk cannot be monitored.",
        expectedState: {
          status: "tracked",
          expectedOutcome: c.expected_outcome,
          linkedTaskRequired: true,
        },
        observedState: {
          linkedTasksCount: 0,
          projectLinked: Boolean(linkedProject),
          explicitOwner: c.owner_label || null,
        },
        relatedEntities: baseEntities,
        evidenceRefs: baseEvidence,
        confidence: linkedProject || c.owner_label ? 0.9 : 0.72,
      });
    }

    // ------------------------------------------------------------------
    // SCENARIO 2: Commitment deadline passed while linked task incomplete
    // ------------------------------------------------------------------
    if (c.deadline) {
      const due = new Date(c.deadline);
      if (!Number.isNaN(due.getTime()) && due.getTime() < now.getTime()) {
        const incompleteTasks = uniqueLinkedTasks.filter((t) => t.status !== "done");
        const overdueDays = Math.max(1, Math.floor((now.getTime() - due.getTime()) / (1000 * 60 * 60 * 24)));

        if (uniqueLinkedTasks.length === 0 || incompleteTasks.length > 0) {
          candidates.push({
            dedupeKey: `commitment_overdue:${c.id}`,
            findingType: "commitment_overdue",
            classification: "confirmed_drift",
            severity: overdueDays >= 7 ? "critical" : "high",
            title: `Overdue ${c.kind} (${overdueDays}d past deadline): ${c.title}`,
            explanation:
              incompleteTasks.length > 0
                ? `Deadline ${due.toISOString().slice(0, 10)} has passed while ${incompleteTasks.length} linked task(s) remain incomplete.`
                : `Deadline ${due.toISOString().slice(0, 10)} has passed and no completed execution task is linked.`,
            expectedState: {
              deadline: due.toISOString(),
              completed: true,
            },
            observedState: {
              overdueDays,
              incompleteTasks: incompleteTasks.map((t) => ({
                id: t.id,
                title: `#${t.task_number} ${t.title}`,
                status: t.status,
              })),
            },
            relatedEntities: baseEntities,
            evidenceRefs: baseEvidence,
            confidence: 0.95,
          });
        }
      }
    }

    // ------------------------------------------------------------------
    // SCENARIO 3: Requirement confirmed but implementation evidence missing
    // ------------------------------------------------------------------
    if (c.kind === "requirement") {
      const evidenceEdges = cRels.filter(
        (r) => r.relation_type === "evidences" || r.relation_type === "supports"
      );
      const hasImplEvidence =
        evidenceEdges.some((r) =>
          ["pr", "commit", "document", "evidence"].includes(
            r.from_type === "commitment" ? r.to_type : r.from_type
          )
        ) || uniqueLinkedTasks.some((t) => t.status === "done");

      if (!hasImplEvidence) {
        candidates.push({
          dedupeKey: `requirement_missing_evidence:${c.id}`,
          findingType: "requirement_missing_evidence",
          classification: snapshot.hasConnectedEvidenceSource
            ? "potential_drift"
            : "insufficient_evidence",
          severity: "medium",
          title: `Missing implementation evidence: ${c.title}`,
          explanation: snapshot.hasConnectedEvidenceSource
            ? "This requirement is confirmed, but no linked PR, commit, runbook update, or completed task evidences implementation."
            : "This requirement lacks linked implementation evidence, and no external code connector (e.g. GitHub) is currently synced to verify status.",
          expectedState: {
            requirementConfirmed: true,
            evidenceRequired: ["pr", "commit", "document", "completed_task"],
          },
          observedState: {
            evidenceEdgesCount: evidenceEdges.length,
            hasConnectedEvidenceSource: snapshot.hasConnectedEvidenceSource,
          },
          relatedEntities: baseEntities,
          evidenceRefs: baseEvidence,
          confidence: snapshot.hasConnectedEvidenceSource ? 0.78 : 0.55,
        });
      }
    }

    // ------------------------------------------------------------------
    // SCENARIO 4: Project or task blocked while commitment remains active
    // ------------------------------------------------------------------
    const blockedTasks = uniqueLinkedTasks.filter((t) => t.status === "blocked");
    const projectAtRisk = linkedProject && (linkedProject.health === "critical" || linkedProject.health === "at_risk");
    if (blockedTasks.length > 0 || projectAtRisk) {
      candidates.push({
        dedupeKey: `blocked_active_commitment:${c.id}`,
        findingType: "blocked_active_commitment",
        classification: "confirmed_drift",
        severity: blockedTasks.length > 0 || linkedProject?.health === "critical" ? "high" : "medium",
        title: `Active ${c.kind} impacted by blocked work: ${c.title}`,
        explanation: blockedTasks.length > 0
          ? `${blockedTasks.length} linked task(s) are marked blocked while this commitment remains active.`
          : `Linked project [${linkedProject!.key}] health is '${linkedProject!.health}'${linkedProject!.health_reason ? `: ${linkedProject!.health_reason}` : "."}`,
        expectedState: {
          commitmentActive: true,
          executionUnblocked: true,
        },
        observedState: {
          blockedTasks: blockedTasks.map((t) => ({ id: t.id, title: `#${t.task_number} ${t.title}` })),
          projectHealth: linkedProject?.health || null,
          projectHealthReason: linkedProject?.health_reason || null,
        },
        relatedEntities: baseEntities,
        evidenceRefs: baseEvidence,
        confidence: 0.9,
      });
    }

    // ------------------------------------------------------------------
    // SCENARIO 5: Connected source conflicts with a previous decision
    // ------------------------------------------------------------------
    const conflictEdges = cRels.filter((r) => r.relation_type === "conflicts_with");
    if (conflictEdges.length > 0) {
      const conflictEvidence: EvidenceRef[] = [...baseEvidence];
      for (const rel of conflictEdges) {
        const otherId = rel.from_type === "commitment" ? rel.to_id : rel.from_id;
        const otherRec = recordMap.get(otherId);
        if (otherRec) {
          conflictEvidence.push({
            sourceSystem: otherRec.source_system,
            recordId: otherRec.id,
            excerpt: otherRec.title,
            url: otherRec.source_url,
          });
        }
      }

      candidates.push({
        dedupeKey: `source_conflicts_decision:${c.id}`,
        findingType: "source_conflicts_decision",
        classification: "confirmed_drift",
        severity: "high",
        title: `Source conflict against ${c.kind}: ${c.title}`,
        explanation: `Detected ${conflictEdges.length} conflicting context relationship(s) linked to this confirmed ${c.kind}. Operator review is required to reconcile expected direction.`,
        expectedState: {
          status: "confirmed",
          expectedOutcome: c.expected_outcome,
        },
        observedState: {
          conflictCount: conflictEdges.length,
        },
        relatedEntities: baseEntities,
        evidenceRefs: conflictEvidence,
        confidence: 0.88,
      });
    }

    // ------------------------------------------------------------------
    // SCENARIO 6: Task marked complete without established evidence
    // ------------------------------------------------------------------
    for (const task of uniqueLinkedTasks) {
      if (task.status !== "done") continue;
      const taskRels = relationsByEntity.get(`task:${task.id}`) || [];
      const hasEvidenceEdge = taskRels.some((r) => r.relation_type === "evidences");
      if (!hasEvidenceEdge) {
        candidates.push({
          dedupeKey: `completed_task_missing_evidence:${task.id}:${c.id}`,
          findingType: "completed_task_missing_evidence",
          classification: "insufficient_evidence",
          severity: "low",
          title: `Completed task lacks verification evidence: #${task.task_number} ${task.title}`,
          explanation: `Task #${task.task_number} is marked done for confirmed ${c.kind} "${c.title}", but no evidence record (PR, commit, test report, or doc update) is linked to verify the outcome.`,
          expectedState: {
            taskStatus: "done",
            verificationEvidenceLinked: true,
          },
          observedState: {
            taskStatus: "done",
            evidenceEdgesCount: 0,
          },
          relatedEntities: baseEntities,
          evidenceRefs: baseEvidence,
          confidence: 0.65,
        });
      }
    }
  }

  return candidates;
}
