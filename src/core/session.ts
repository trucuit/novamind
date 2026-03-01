import { randomUUID } from 'crypto';
import type Database from 'better-sqlite3';
import { getDb } from './db.js';
import { getPersona } from './persona.js';
import type { OllamaMessage } from './ollama.js';

export interface Session {
  id: string;
  title: string;
  persona: string;
  model: string;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: number;
  session_id: string;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  model: string | null;
  tokens_used: number | null;
  created_at: string;
}

export class SessionManager {
  private db: Database.Database;

  constructor(dbPath: string) {
    this.db = getDb(dbPath);
  }

  createSession(
    persona: string = 'default',
    model: string = 'dolphin3',
  ): Session {
    const id = randomUUID();
    const stmt = this.db.prepare(`
      INSERT INTO sessions (id, title, persona, model) VALUES (?, ?, ?, ?)
    `);
    stmt.run(id, 'New Chat', persona, model);
    return this.getSession(id)!;
  }

  getSession(id: string): Session | null {
    const stmt = this.db.prepare('SELECT * FROM sessions WHERE id = ?');
    return stmt.get(id) as Session | null;
  }

  listSessions(limit: number = 50): Session[] {
    const stmt = this.db.prepare(
      'SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?',
    );
    return stmt.all(limit) as Session[];
  }

  updateSessionTitle(id: string, title: string): void {
    this.db
      .prepare(
        "UPDATE sessions SET title = ?, updated_at = datetime('now') WHERE id = ?",
      )
      .run(title, id);
  }

  updateSessionPersona(id: string, persona: string): void {
    this.db
      .prepare(
        "UPDATE sessions SET persona = ?, updated_at = datetime('now') WHERE id = ?",
      )
      .run(persona, id);
  }

  deleteSession(id: string): void {
    this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  }

  addMessage(
    sessionId: string,
    role: Message['role'],
    content: string,
    model?: string,
    tokensUsed?: number,
  ): Message {
    const stmt = this.db.prepare(`
      INSERT INTO messages (session_id, role, content, model, tokens_used) VALUES (?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
      sessionId,
      role,
      content,
      model || null,
      tokensUsed || null,
    );

    // Update session timestamp
    this.db
      .prepare("UPDATE sessions SET updated_at = datetime('now') WHERE id = ?")
      .run(sessionId);

    // Auto-title on first user message
    const messageCount = (
      this.db
        .prepare(
          "SELECT COUNT(*) as count FROM messages WHERE session_id = ? AND role = 'user'",
        )
        .get(sessionId) as { count: number }
    ).count;
    if (messageCount === 1 && role === 'user') {
      const title =
        content.substring(0, 60) + (content.length > 60 ? '...' : '');
      this.updateSessionTitle(sessionId, title);
    }

    return this.getMessage(Number(result.lastInsertRowid))!;
  }

  getMessage(id: number): Message | null {
    return this.db
      .prepare('SELECT * FROM messages WHERE id = ?')
      .get(id) as Message | null;
  }

  getMessages(sessionId: string): Message[] {
    return this.db
      .prepare(
        'SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC',
      )
      .all(sessionId) as Message[];
  }

  getOllamaMessages(sessionId: string, personaId: string): OllamaMessage[] {
    const persona = getPersona(personaId);
    const messages = this.getMessages(sessionId);

    const ollamaMessages: OllamaMessage[] = [
      { role: 'system', content: persona.systemPrompt },
    ];

    for (const msg of messages) {
      if (msg.role !== 'system') {
        ollamaMessages.push({
          role: msg.role as OllamaMessage['role'],
          content: msg.content,
        });
      }
    }

    return ollamaMessages;
  }

  clearMessages(sessionId: string): void {
    this.db.prepare('DELETE FROM messages WHERE session_id = ?').run(sessionId);
  }
}
