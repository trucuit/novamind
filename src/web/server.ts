import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import multer from 'multer';
import { loadConfig } from '../core/config.js';
import { OllamaClient } from '../core/ollama.js';
import { SessionManager } from '../core/session.js';
import { getPersona, listPersonas } from '../core/persona.js';
import { RAGEngine } from '../core/rag.js';
import { getOllamaTools, executeTool, listTools } from '../core/tools.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const config = loadConfig();
const app = express();
const server = createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const ollama = new OllamaClient(config.ollama.host);
const sessionManager = new SessionManager(config.db.path);
const upload = multer({ dest: '/tmp/novamind-uploads/' });

// ── Middleware ─────────────────────────────────────────────
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// ── REST API ──────────────────────────────────────────────

// Health
app.get('/api/health', async (_req, res) => {
  const ollamaOk = await ollama.healthCheck();
  res.json({ status: 'ok', ollama: ollamaOk });
});

// Models
app.get('/api/models', async (_req, res) => {
  try {
    const models = await ollama.listModels();
    res.json(models);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Personas
app.get('/api/personas', (_req, res) => {
  res.json(listPersonas());
});

// Sessions
app.get('/api/sessions', (_req, res) => {
  res.json(sessionManager.listSessions());
});

app.post('/api/sessions', (req, res) => {
  const { persona, model } = req.body;
  const session = sessionManager.createSession(
    persona || config.defaultPersona,
    model || config.ollama.model,
  );
  res.json(session);
});

app.get('/api/sessions/:id', (req, res) => {
  const session = sessionManager.getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found' });
  const messages = sessionManager.getMessages(req.params.id);
  res.json({ ...session, messages });
});

app.delete('/api/sessions/:id', (req, res) => {
  sessionManager.deleteSession(req.params.id);
  res.json({ success: true });
});

// Tools
app.get('/api/tools', (_req, res) => {
  res.json(listTools());
});

// Documents (RAG)
app.get('/api/documents', (_req, res) => {
  const rag = new RAGEngine(config.db.path, config.ollama.host);
  res.json(rag.listDocuments());
});

app.post('/api/documents', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const rag = new RAGEngine(config.db.path, config.ollama.host);
    const doc = await rag.ingestFile(
      req.file.path,
      config.rag.chunkSize,
      config.rag.chunkOverlap,
    );
    res.json(doc);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.delete('/api/documents/:id', (req, res) => {
  const rag = new RAGEngine(config.db.path, config.ollama.host);
  rag.deleteDocument(req.params.id);
  res.json({ success: true });
});

// ── Socket.IO ─────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`🔗 Client connected: ${socket.id}`);

  socket.on(
    'chat',
    async (data: {
      sessionId: string;
      message: string;
      model?: string;
      persona?: string;
      useTools?: boolean;
      useRag?: boolean;
    }) => {
      const {
        sessionId,
        message,
        model,
        persona: personaId,
        useTools,
        useRag,
      } = data;
      const resolvedModel = model || config.ollama.model;
      const resolvedPersona = personaId || config.defaultPersona;
      const persona = getPersona(resolvedPersona);

      // Save user message
      sessionManager.addMessage(sessionId, 'user', message);

      // Build messages
      const ollamaMessages = sessionManager.getOllamaMessages(
        sessionId,
        resolvedPersona,
      );

      // RAG context
      if (useRag) {
        try {
          const rag = new RAGEngine(config.db.path, config.ollama.host);
          const chunks = await rag.search(message);
          if (chunks.length > 0) {
            ollamaMessages[0].content += rag.buildRAGContext(chunks);
          }
        } catch {
          // RAG failed silently
        }
      }

      // Stream response
      try {
        const tools = useTools ? getOllamaTools() : undefined;
        let fullResponse = '';

        socket.emit('chat:start', {
          persona: {
            name: persona.name,
            emoji: persona.emoji,
            color: persona.color,
          },
        });

        for await (const chunk of ollama.chatStream({
          model: resolvedModel,
          messages: ollamaMessages,
          tools,
        })) {
          const text = chunk.message?.content || '';
          if (text) {
            socket.emit('chat:chunk', { text });
            fullResponse += text;
          }

          // Handle tool calls
          if (chunk.message?.role === 'tool' && chunk.done) {
            // Tool call response handling would go here
          }
        }

        socket.emit('chat:end', { fullResponse });
        sessionManager.addMessage(
          sessionId,
          'assistant',
          fullResponse,
          resolvedModel,
        );
      } catch (err) {
        socket.emit('chat:error', { error: (err as Error).message });
      }
    },
  );

  socket.on('disconnect', () => {
    console.log(`🔌 Client disconnected: ${socket.id}`);
  });
});

// ── Start Server ──────────────────────────────────────────
server.listen(config.server.port, config.server.host, () => {
  console.log(`
\x1b[35m╔══════════════════════════════════════╗
║  🧠 N O V A M I N D                 ║
║  AI Agent powered by Ollama          ║
╚══════════════════════════════════════╝\x1b[0m

  🌐 Web UI:  http://localhost:${config.server.port}
  🤖 Ollama:  ${config.ollama.host}
  📦 Model:   ${config.ollama.model}
  💾 DB:      ${config.db.path}
  `);
});

export { app, server };
