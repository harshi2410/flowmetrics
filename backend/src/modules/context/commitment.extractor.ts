import { z } from "zod";
import { aiProvider } from "../ai/ai.provider.js";
import { ExtractedCommitmentItemSchema } from "./context.schema.js";
import type { ExtractedCommitmentCandidate } from "./context.types.js";

const ExtractionEnvelopeSchema = z.object({
  items: z.array(ExtractedCommitmentItemSchema),
});

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9,
  nov: 10, november: 10, dec: 11, december: 11,
};

/**
 * Extracts ONLY explicit ISO (YYYY-MM-DD) or explicit "Month DD[, YYYY]" deadlines.
 * Never invents or guesses relative/ambiguous dates like "soon" or "next week".
 */
export function extractExplicitDeadline(sentence: string, referenceYear = new Date().getUTCFullYear()): string | null {
  const isoMatch = sentence.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const parsed = new Date(`${isoMatch[1]}T17:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  const monthMatch = sentence.match(
    /\b(?:by|due|before|on)\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(\d{4}))?\b/i
  );
  if (monthMatch) {
    const month = MONTH_MAP[monthMatch[1].toLowerCase()];
    const day = Number(monthMatch[2]);
    const year = monthMatch[3] ? Number(monthMatch[3]) : referenceYear;
    if (month !== undefined && day >= 1 && day <= 31) {
      const parsed = new Date(Date.UTC(year, month, day, 17, 0, 0));
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }

  return null;
}

/**
 * Extracts ONLY explicit owners (e.g., "Owner: Alice", "@bob", "Alice will ...").
 * Returns null when ownership is ambiguous or unstated — never invents an owner.
 */
export function extractExplicitOwner(sentence: string): string | null {
  const labelMatch = sentence.match(/\b(?:owner|assignee|lead)\s*:\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);
  if (labelMatch) return labelMatch[1].trim();

  const mentionMatch = sentence.match(/@([a-zA-Z0-9._-]{2,40})/);
  if (mentionMatch) return mentionMatch[1].trim();

  const willMatch = sentence.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:will|to|agreed to|commits? to|must|should)\b/);
  if (willMatch) {
    const candidate = willMatch[1].trim();
    const stopWords = new Set(["We", "Team", "Someone", "Everyone", "They", "This", "That", "It", "Engineering"]);
    if (!stopWords.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Conservative deterministic extractor used when no external LLM key is configured
 * or if the LLM response fails strict Zod validation.
 */
export function extractCommitmentsDeterministic(text: string): ExtractedCommitmentCandidate[] {
  const rawLines = text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((line) => line.length >= 12);

  const candidates: ExtractedCommitmentCandidate[] = [];

  for (const line of rawLines) {
    const lower = line.toLowerCase();

    const isDecision =
      /^decision\s*:/i.test(line) ||
      /\b(decided to|we decided|agreed that|approved to|decision made|will standardize on)\b/i.test(lower);
    const isRequirement =
      /^requirement\s*:/i.test(line) ||
      /\b(must support|must include|requirement:|required to|shall support|needs to support)\b/i.test(lower);
    const isCommitment =
      /^(?:action|todo|commitment)\s*:/i.test(line) ||
      /\b(will|agreed to|commit(?:s|ted)? to|promised to|responsible for|deadline|due by|by \d{4}-\d{2}-\d{2})\b/i.test(lower);

    if (!isDecision && !isRequirement && !isCommitment) {
      continue;
    }

    const kind = isDecision ? "decision" : isRequirement ? "requirement" : "commitment";
    const ownerLabel = extractExplicitOwner(line);
    const deadline = extractExplicitDeadline(line);

    const ambiguities: string[] = [];
    if (kind === "commitment" && !ownerLabel) {
      ambiguities.push("No explicit owner stated.");
    }
    if (kind === "commitment" && !deadline) {
      if (/\b(soon|asap|next week|next month|later|eventually|tbd)\b/i.test(lower)) {
        ambiguities.push("Deadline phrase is relative or vague; left blank intentionally.");
      } else {
        ambiguities.push("No explicit deadline stated.");
      }
    }

    const cleanedTitle = line
      .replace(/^(?:decision|requirement|action|todo|commitment)\s*:\s*/i, "")
      .trim()
      .slice(0, 140);

    const baseConfidence = kind === "decision" ? 0.78 : kind === "requirement" ? 0.76 : 0.74;
    const confidencePenalty = ambiguities.length * 0.1;
    const confidence = Number(Math.max(0.35, Math.min(0.95, baseConfidence - confidencePenalty)).toFixed(3));

    candidates.push({
      kind,
      title: cleanedTitle,
      expectedOutcome: line,
      ownerLabel,
      deadline,
      confidence,
      ambiguityNotes: ambiguities.length > 0 ? ambiguities.join(" ") : null,
      evidenceExcerpt: line.slice(0, 600),
      requiresConfirmation: ambiguities.length > 0 || confidence < 0.85,
    });
  }

  return candidates;
}

/**
 * Extracts structured commitments, decisions, and requirements from raw text.
 * Uses OpenAI via existing aiProvider when OPENAI_API_KEY is configured;
 * validates strictly with Zod and never fabricates missing owners or deadlines.
 */
export async function extractCommitmentsFromText(text: string): Promise<{
  items: ExtractedCommitmentCandidate[];
  extractor: "openai_llm" | "deterministic_local";
}> {
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.startsWith("sk-"));

  if (hasOpenAi) {
    try {
      const result = await aiProvider.generateCompletion({
        systemPrompt: [
          "Extract ONLY explicit decisions, requirements, and commitments from the provided text.",
          "Return valid JSON: { \"items\": [{ kind, title, expectedOutcome, ownerLabel, deadline, confidence, ambiguityNotes, evidenceExcerpt, requiresConfirmation }] }.",
          "CRITICAL RULES:",
          "- kind must be 'commitment' | 'decision' | 'requirement'.",
          "- Set ownerLabel to null unless a specific person or handle is explicitly named.",
          "- Set deadline to null unless an explicit calendar date is stated (ISO-8601 with Z offset).",
          "- Never invent owners or deadlines.",
          "- Mark requiresConfirmation = true whenever owner, deadline, or scope is ambiguous or confidence < 0.85.",
        ].join("\n"),
        userPrompt: text,
        jsonMode: true,
        temperature: 0.1,
      });

      if (result.model !== "flowmetrics-neural-engine-v2" && result.parsedJson) {
        const parsed = ExtractionEnvelopeSchema.safeParse(result.parsedJson);
        if (parsed.success) {
          return {
            items: parsed.data.items.map((item) => ({
              ...item,
              requiresConfirmation:
                item.requiresConfirmation ||
                !item.ownerLabel ||
                (item.kind === "commitment" && !item.deadline) ||
                item.confidence < 0.85,
            })),
            extractor: "openai_llm",
          };
        }
      }
    } catch {
      // Safely fall through to deterministic extractor
    }
  }

  return {
    items: extractCommitmentsDeterministic(text),
    extractor: "deterministic_local",
  };
}
