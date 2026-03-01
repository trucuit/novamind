import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import type Database from 'better-sqlite3';
import { getDb } from './db.js';
import { OllamaClient } from './ollama.js';

export interface DocumentMeta {
  id: string;
  filename: string;
  chunk_count: number;
  created_at: string;
}

export interface DocumentChunk {
  id: number;
  document_id: string;
  chunk_index: number;
  content: string;
  embedding: number[] | null;
}

export class RAGEngine {
  private db: Database.Database;
  private ollama: OllamaClient;
  private embeddingModel: string;

  constructor(
    dbPath: string,
    ollamaHost: string,
    embeddingModel: string = 'nomic-embed-text',
  ) {
    this.db = getDb(dbPath);
    this.ollama = new OllamaClient(ollamaHost);
    this.embeddingModel = embeddingModel;
  }

  async ingestFile(
    filePath: string,
    chunkSize: number = 500,
    chunkOverlap: number = 50,
  ): Promise<DocumentMeta> {
    const content = readFileSync(filePath, 'utf-8');
    const filename = filePath.split('/').pop() || filePath;
    return this.ingestText(filename, content, chunkSize, chunkOverlap);
  }

  async ingestText(
    filename: string,
    content: string,
    chunkSize: number = 500,
    chunkOverlap: number = 50,
  ): Promise<DocumentMeta> {
    const id = randomUUID();
    const chunks = this.chunkText(content, chunkSize, chunkOverlap);

    // Store document
    this.db
      .prepare(
        'INSERT INTO documents (id, filename, content, chunk_count) VALUES (?, ?, ?, ?)',
      )
      .run(id, filename, content, chunks.length);

    // Store chunks with embeddings
    const insertChunk = this.db.prepare(
      'INSERT INTO document_chunks (document_id, chunk_index, content, embedding) VALUES (?, ?, ?, ?)',
    );

    for (let i = 0; i < chunks.length; i++) {
      let embedding: number[] = [];
      try {
        embedding = await this.ollama.generateEmbedding(
          this.embeddingModel,
          chunks[i],
        );
      } catch {
        // Embedding model not available — store without embeddings
      }
      insertChunk.run(id, i, chunks[i], JSON.stringify(embedding));
    }

    return {
      id,
      filename,
      chunk_count: chunks.length,
      created_at: new Date().toISOString(),
    };
  }

  async search(query: string, topK: number = 3): Promise<string[]> {
    let queryEmbedding: number[] = [];
    try {
      queryEmbedding = await this.ollama.generateEmbedding(
        this.embeddingModel,
        query,
      );
    } catch {
      // Fallback to keyword search if embedding model unavailable
      return this.keywordSearch(query, topK);
    }

    if (queryEmbedding.length === 0) {
      return this.keywordSearch(query, topK);
    }

    const allChunks = this.db
      .prepare(
        'SELECT content, embedding FROM document_chunks WHERE embedding IS NOT NULL',
      )
      .all() as { content: string; embedding: string }[];

    const scored = allChunks
      .map((chunk) => {
        const embedding = JSON.parse(chunk.embedding) as number[];
        if (embedding.length === 0) return { content: chunk.content, score: 0 };
        return {
          content: chunk.content,
          score: this.cosineSimilarity(queryEmbedding, embedding),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return scored.map((s) => s.content);
  }

  private keywordSearch(query: string, topK: number): string[] {
    const keywords = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 2);
    if (keywords.length === 0) return [];

    const allChunks = this.db
      .prepare('SELECT content FROM document_chunks')
      .all() as { content: string }[];

    const scored = allChunks
      .map((chunk) => {
        const lower = chunk.content.toLowerCase();
        const score = keywords.reduce(
          (sum, kw) => sum + (lower.includes(kw) ? 1 : 0),
          0,
        );
        return { content: chunk.content, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return scored.map((s) => s.content);
  }

  listDocuments(): DocumentMeta[] {
    return this.db
      .prepare(
        'SELECT id, filename, chunk_count, created_at FROM documents ORDER BY created_at DESC',
      )
      .all() as DocumentMeta[];
  }

  deleteDocument(id: string): void {
    this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);
  }

  buildRAGContext(chunks: string[]): string {
    if (chunks.length === 0) return '';
    return `\n\n--- RELEVANT CONTEXT FROM DOCUMENTS ---\n${chunks.map((c, i) => `[Source ${i + 1}]:\n${c}`).join('\n\n')}\n--- END CONTEXT ---\n\nUse the above context to help answer the user's question. If the context doesn't contain relevant information, answer based on your general knowledge.`;
  }

  private chunkText(
    text: string,
    chunkSize: number,
    overlap: number,
  ): string[] {
    const chunks: string[] = [];
    const sentences = text.split(/(?<=[.!?])\s+/);
    let current = '';

    for (const sentence of sentences) {
      if ((current + ' ' + sentence).length > chunkSize && current.length > 0) {
        chunks.push(current.trim());
        // Keep overlap
        const words = current.split(' ');
        const overlapWords = words.slice(-Math.floor(overlap / 5));
        current = overlapWords.join(' ') + ' ' + sentence;
      } else {
        current = current ? current + ' ' + sentence : sentence;
      }
    }

    if (current.trim()) {
      chunks.push(current.trim());
    }

    return chunks.length > 0 ? chunks : [text];
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    const denominator = Math.sqrt(normA) * Math.sqrt(normB);
    return denominator === 0 ? 0 : dotProduct / denominator;
  }
}
