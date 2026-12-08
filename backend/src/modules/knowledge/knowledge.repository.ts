import crypto from "node:crypto";
import { query } from "../../db/pool.js";
import { aiProvider, computeLocalEmbedding } from "../ai/ai.provider.js";

export interface KnowledgeDocumentRow {
  id: string;
  organization_id: string;
  title: string;
  source_type: string;
  content: string;
  status: "indexed" | "processing" | "failed";
  chunk_count: number;
  metadata: Record<string, any>;
  created_at: Date;
  updated_at: Date;
}

export interface KnowledgeChunkRow {
  id: string;
  organization_id: string;
  document_id: string;
  document_title?: string;
  chunk_index: number;
  content: string;
  token_count: number;
  embedding: number[];
  metadata: Record<string, any>;
  similarity?: number;
  created_at: Date;
}

// In-Memory Fallback
const memDocs = new Map<string, KnowledgeDocumentRow>();
const memChunks = new Map<string, KnowledgeChunkRow[]>();

function cosineSimilarity(v1: number[], v2: number[]): number {
  if (v1.length !== v2.length || v1.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < v1.length; i++) {
    dot += v1[i] * v2[i];
  }
  return Math.max(0, Math.min(1, Number(dot.toFixed(4))));
}

export class KnowledgeRepository {
  private pgVectorSupported: boolean | null = null;

  /**
   * Detects once whether PostgreSQL has the pgvector `embedding_vec` column available.
   */
  private async hasPgVector(): Promise<boolean> {
    if (this.pgVectorSupported !== null) return this.pgVectorSupported;
    try {
      const res = await query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM information_schema.columns
           WHERE table_name = 'knowledge_chunks'
             AND column_name = 'embedding_vec'
         ) AS exists`
      );
      this.pgVectorSupported = Boolean(res.rows[0]?.exists);
    } catch {
      this.pgVectorSupported = false;
    }
    return this.pgVectorSupported;
  }

  async createDocument(
    orgId: string,
    title: string,
    sourceType: string,
    content: string,
    metadata: Record<string, any> = {}
  ): Promise<KnowledgeDocumentRow> {
    const docId = crypto.randomUUID();
    const chunks = this.chunkText(content);
    const chunkCount = chunks.length;
    const chunkEmbeddings = await Promise.all(
      chunks.map((chunkText) => aiProvider.generateEmbedding(chunkText))
    );
    const usePgVector = await this.hasPgVector();

    try {
      const docSql = `
        INSERT INTO knowledge_documents (id, organization_id, title, source_type, content, status, chunk_count, metadata)
        VALUES ($1, $2, $3, $4, $5, 'indexed', $6, $7::jsonb)
        RETURNING *
      `;
      const docRes = await query<KnowledgeDocumentRow>(docSql, [
        docId,
        orgId,
        title,
        sourceType,
        content,
        chunkCount,
        JSON.stringify({
          ...metadata,
          embeddingModel: chunkEmbeddings[0]?.model || "flowmetrics-local-hash-v1",
        }),
      ]);

      // Insert chunks with OpenAI text-embedding-3-small (or local vector fallback)
      for (let i = 0; i < chunks.length; i++) {
        const chunkText = chunks[i];
        const embResult = chunkEmbeddings[i];
        const chunkMeta = {
          ...metadata,
          embeddingModel: embResult.model,
          embeddingDimensions: embResult.dimensions,
        };

        if (usePgVector && embResult.dimensions === 1536) {
          const vectorLiteral = `[${embResult.embedding.join(",")}]`;
          const chunkSql = `
            INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, content, token_count, embedding, embedding_vec, metadata)
            VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::vector, $8::jsonb)
          `;
          await query(chunkSql, [
            orgId,
            docId,
            i,
            chunkText,
            embResult.tokens,
            JSON.stringify(embResult.embedding),
            vectorLiteral,
            JSON.stringify(chunkMeta),
          ]);
        } else {
          const chunkSql = `
            INSERT INTO knowledge_chunks (organization_id, document_id, chunk_index, content, token_count, embedding, metadata)
            VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
          `;
          await query(chunkSql, [
            orgId,
            docId,
            i,
            chunkText,
            embResult.tokens,
            JSON.stringify(embResult.embedding),
            JSON.stringify(chunkMeta),
          ]);
        }
      }

      if (docRes.rowCount > 0 && docRes.rows[0]) return docRes.rows[0];
    } catch {
      // fallback
    }

    const doc: KnowledgeDocumentRow = {
      id: docId,
      organization_id: orgId,
      title,
      source_type: sourceType,
      content,
      status: "indexed",
      chunk_count: chunkCount,
      metadata: {
        ...metadata,
        embeddingModel: chunkEmbeddings[0]?.model || "flowmetrics-local-hash-v1",
      },
      created_at: new Date(),
      updated_at: new Date(),
    };
    memDocs.set(docId, doc);

    const chunkRows: KnowledgeChunkRow[] = chunks.map((c, idx) => ({
      id: crypto.randomUUID(),
      organization_id: orgId,
      document_id: docId,
      document_title: title,
      chunk_index: idx,
      content: c,
      token_count: chunkEmbeddings[idx]?.tokens || Math.round(c.length / 4),
      embedding: chunkEmbeddings[idx]?.embedding || computeLocalEmbedding(c),
      metadata: {
        ...metadata,
        embeddingModel: chunkEmbeddings[idx]?.model || "flowmetrics-local-hash-v1",
      },
      created_at: new Date(),
    }));
    memChunks.set(docId, chunkRows);

    return doc;
  }

  async listDocuments(orgId: string): Promise<KnowledgeDocumentRow[]> {
    try {
      const sql = `SELECT * FROM knowledge_documents WHERE organization_id = $1 ORDER BY created_at DESC`;
      const res = await query<KnowledgeDocumentRow>(sql, [orgId]);
      if (res.rowCount > 0) return res.rows;
    } catch {
      // fallback
    }

    let list = Array.from(memDocs.values()).filter((d) => d.organization_id === orgId);
    if (list.length === 0) {
      // Seed default runbook for demo resilience
      const seedDoc = await this.createDocument(
        orgId,
        "RUNBOOK-101: Webhook Ingress Gateway 504 Timeout Troubleshooting",
        "runbook",
        "When high webhook volume causes 504 Gateway Timeouts, investigate Redis connection pool saturation and Envoy ingress worker thread exhaustion. Steps: 1. Verify Redis cluster CPU and memory headroom. 2. Scale up replica pods using kubectl scale deployment webhook-receiver --replicas=12. 3. Check client connection keep-alive headers. 4. If error rate > 5%, enable fallback rate limiting.",
        { category: "infrastructure", tags: ["envoy", "redis", "gateway", "504"] }
      );
      return [seedDoc];
    }
    return list;
  }

  async queryKnowledge(orgId: string, searchPhrase: string, limit: number = 5): Promise<KnowledgeChunkRow[]> {
    const queryEmbResult = await aiProvider.generateEmbedding(searchPhrase);
    const queryVector = queryEmbResult.embedding;
    const localQueryVector = computeLocalEmbedding(searchPhrase);
    const searchTerms = searchPhrase.toLowerCase().split(/\s+/).filter(Boolean);
    const usePgVector = await this.hasPgVector();

    try {
      // Native pgvector cosine distance search when pgvector + 1536-dim OpenAI embeddings are present
      if (usePgVector && queryEmbResult.dimensions === 1536) {
        const vectorLiteral = `[${queryVector.join(",")}]`;
        const pgVecSql = `
          SELECT
            c.id,
            c.organization_id,
            c.document_id,
            d.title AS document_title,
            c.chunk_index,
            c.content,
            c.token_count,
            c.embedding,
            c.metadata,
            c.created_at,
            GREATEST(0, LEAST(1, (1 - (c.embedding_vec <=> $2::vector)))) AS vector_sim
          FROM knowledge_chunks c
          JOIN knowledge_documents d ON d.id = c.document_id
          WHERE c.organization_id = $1
            AND c.embedding_vec IS NOT NULL
          ORDER BY c.embedding_vec <=> $2::vector ASC
          LIMIT $3
        `;
        const pgRes = await query<KnowledgeChunkRow & { vector_sim: number }>(pgVecSql, [
          orgId,
          vectorLiteral,
          Math.max(limit * 2, 10),
        ]);
        if (pgRes.rowCount && pgRes.rowCount > 0) {
          const blended = pgRes.rows.map((row) => {
            const contentLower = row.content.toLowerCase();
            let matchCount = 0;
            for (const term of searchTerms) {
              if (contentLower.includes(term)) matchCount++;
            }
            const keywordBoost = searchTerms.length > 0 ? (matchCount / searchTerms.length) * 0.3 : 0;
            const totalScore = Math.min(1.0, Number((Number(row.vector_sim) * 0.7 + keywordBoost).toFixed(4)));
            return { ...row, similarity: totalScore };
          });
          blended.sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
          return blended.slice(0, limit);
        }
      }

      const sql = `
        SELECT 
          c.*,
          d.title AS document_title
        FROM knowledge_chunks c
        JOIN knowledge_documents d ON d.id = c.document_id
        WHERE c.organization_id = $1
      `;
      const res = await query<KnowledgeChunkRow>(sql, [orgId]);
      if (res.rowCount && res.rowCount > 0) {
        return this.rankChunks(res.rows, queryVector, localQueryVector, searchTerms, limit);
      }
    } catch {
      // fallback
    }

    const orgDocs = Array.from(memDocs.values()).filter((d) => d.organization_id === orgId);
    if (orgDocs.length === 0) {
      await this.listDocuments(orgId); // triggers seed
    }

    const allChunks: KnowledgeChunkRow[] = [];
    for (const doc of Array.from(memDocs.values()).filter((d) => d.organization_id === orgId)) {
      const chunks = memChunks.get(doc.id) || [];
      allChunks.push(...chunks);
    }

    return this.rankChunks(allChunks, queryVector, localQueryVector, searchTerms, limit);
  }

  private rankChunks(
    chunks: KnowledgeChunkRow[],
    queryVector: number[],
    localQueryVector: number[],
    searchTerms: string[],
    limit: number
  ): KnowledgeChunkRow[] {
    const scored = chunks.map((chunk) => {
      let emb = chunk.embedding;
      if (typeof emb === "string") {
        try {
          emb = JSON.parse(emb);
        } catch {
          emb = computeLocalEmbedding(chunk.content);
        }
      } else if (!Array.isArray(emb) || emb.length === 0) {
        emb = computeLocalEmbedding(chunk.content);
      }

      // Align dimensions cleanly if legacy 32-dim chunks coexist with 1536-dim OpenAI embeddings
      const vectorSim =
        emb.length === queryVector.length
          ? cosineSimilarity(queryVector, emb)
          : cosineSimilarity(
              localQueryVector,
              emb.length === 32 ? emb : computeLocalEmbedding(chunk.content)
            );

      // Hybrid boost for exact keyword matches
      const contentLower = chunk.content.toLowerCase();
      let matchCount = 0;
      for (const term of searchTerms) {
        if (contentLower.includes(term)) matchCount++;
      }
      const keywordBoost = searchTerms.length > 0 ? (matchCount / searchTerms.length) * 0.3 : 0;
      const totalScore = Math.min(1.0, Number((vectorSim * 0.7 + keywordBoost).toFixed(4)));

      return {
        ...chunk,
        similarity: totalScore,
      };
    });

    scored.sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
    return scored.slice(0, limit);
  }

  private chunkText(text: string, chunkSizeWords: number = 100, overlapWords: number = 20): string[] {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length <= chunkSizeWords) return [text];

    const chunks: string[] = [];
    let start = 0;
    while (start < words.length) {
      const end = Math.min(start + chunkSizeWords, words.length);
      chunks.push(words.slice(start, end).join(" "));
      if (end >= words.length) break;
      start += chunkSizeWords - overlapWords;
    }
    return chunks;
  }
}

export const knowledgeRepository = new KnowledgeRepository();
