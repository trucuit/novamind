// ═══════════════════════════════════════════════
// NovaMind — Frontend App
// ═══════════════════════════════════════════════

const socket = io();
let currentSessionId = null;
let currentPersona = 'default';
let currentModel = 'dolphin3';
let isStreaming = false;
let sessions = [];

// ── DOM Elements ─────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const messageInput = $('#messageInput');
const sendBtn = $('#sendBtn');
const cancelBtn = $('#cancelBtn');
const messagesContainer = $('#messagesContainer');
const welcomeScreen = $('#welcomeScreen');
const sessionsList = $('#sessionsList');
const personaSelect = $('#personaSelect');
const modelSelect = $('#modelSelect');
const topbarModel = $('#topbarModel');
const topbarPersona = $('#topbarPersona');
const newChatBtn = $('#newChatBtn');
const settingsBtn = $('#settingsBtn');
const settingsModal = $('#settingsModal');
const closeSettings = $('#closeSettings');
const sidebarToggle = $('#sidebarToggle');
const sidebar = $('#sidebar');
const searchInput = $('#searchInput');
const ragToggle = $('#ragToggle');
const toolsToggle = $('#toolsToggle');
const ragUpload = $('#ragUpload');
const documentsList = $('#documentsList');

// ── Initialize ───────────────────────────────────
async function init() {
  await loadModels();
  await loadPersonas();
  await loadSessions();
  await loadDocuments();
  setupEventListeners();
}

async function loadModels() {
  try {
    const res = await fetch('/api/models');
    const models = await res.json();
    modelSelect.innerHTML = '';
    const settingModel = $('#settingModel');
    if (settingModel) settingModel.innerHTML = '';

    models.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.name;
      opt.textContent = m.name;
      modelSelect.appendChild(opt);

      if (settingModel) {
        const opt2 = opt.cloneNode(true);
        settingModel.appendChild(opt2);
      }
    });

    if (models.length > 0) {
      currentModel = models[0].name;
      modelSelect.value = currentModel;
      topbarModel.textContent = currentModel;
    }
  } catch (e) {
    console.error('Failed to load models:', e);
  }
}

async function loadPersonas() {
  try {
    const res = await fetch('/api/personas');
    const personas = await res.json();
    personaSelect.innerHTML = '';
    const settingPersona = $('#settingPersona');
    if (settingPersona) settingPersona.innerHTML = '';

    personas.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.emoji} ${p.name}`;
      personaSelect.appendChild(opt);

      if (settingPersona) {
        const opt2 = opt.cloneNode(true);
        settingPersona.appendChild(opt2);
      }
    });

    personaSelect.value = currentPersona;
    updateTopbarPersona();
  } catch (e) {
    console.error('Failed to load personas:', e);
  }
}

async function loadSessions() {
  try {
    const res = await fetch('/api/sessions');
    sessions = await res.json();
    renderSessions();
  } catch (e) {
    console.error('Failed to load sessions:', e);
  }
}

async function loadDocuments() {
  try {
    const res = await fetch('/api/documents');
    const docs = await res.json();
    documentsList.innerHTML = '';
    docs.forEach((doc) => {
      const div = document.createElement('div');
      div.className = 'doc-item';
      div.innerHTML = `
        <span class="doc-name">📄 ${doc.filename} (${doc.chunk_count} chunks)</span>
        <button class="doc-delete" data-id="${doc.id}">✕</button>
      `;
      documentsList.appendChild(div);
    });

    // Delete handlers
    documentsList.querySelectorAll('.doc-delete').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await fetch(`/api/documents/${btn.dataset.id}`, { method: 'DELETE' });
        await loadDocuments();
      });
    });
  } catch (e) {
    console.error('Failed to load documents:', e);
  }
}

function renderSessions(filter = '') {
  const filtered = filter
    ? sessions.filter((s) =>
        s.title.toLowerCase().includes(filter.toLowerCase()),
      )
    : sessions;

  sessionsList.innerHTML = '';
  filtered.forEach((s) => {
    const div = document.createElement('div');
    div.className = `session-item${s.id === currentSessionId ? ' active' : ''}`;
    div.dataset.id = s.id;

    const time = new Date(s.updated_at).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });

    div.innerHTML = `
      <span class="session-emoji">💬</span>
      <span class="session-title">${escapeHtml(s.title)}</span>
      <span class="session-time">${time}</span>
      <button class="session-delete" title="Delete">✕</button>
    `;

    div.addEventListener('click', (e) => {
      if (e.target.classList.contains('session-delete')) {
        e.stopPropagation();
        deleteSession(s.id);
        return;
      }
      loadSession(s.id);
    });

    sessionsList.appendChild(div);
  });
}

// ── Session Management ───────────────────────────
async function createSession() {
  try {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ persona: currentPersona, model: currentModel }),
    });
    const session = await res.json();
    currentSessionId = session.id;
    await loadSessions();
    clearMessages();
    showWelcome();
    messageInput.focus();
  } catch (e) {
    console.error('Failed to create session:', e);
  }
}

async function loadSession(id) {
  try {
    const res = await fetch(`/api/sessions/${id}`);
    const data = await res.json();
    currentSessionId = data.id;
    currentPersona = data.persona;
    currentModel = data.model;

    personaSelect.value = currentPersona;
    modelSelect.value = currentModel;
    topbarModel.textContent = currentModel;
    updateTopbarPersona();

    clearMessages();
    hideWelcome();

    // Render existing messages
    if (data.messages && data.messages.length > 0) {
      data.messages.forEach((msg) => {
        if (msg.role === 'user' || msg.role === 'assistant') {
          appendMessage(msg.role, msg.content);
        }
      });
    } else {
      showWelcome();
    }

    renderSessions();
    scrollToBottom();
  } catch (e) {
    console.error('Failed to load session:', e);
  }
}

async function deleteSession(id) {
  try {
    await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
    if (currentSessionId === id) {
      currentSessionId = null;
      clearMessages();
      showWelcome();
    }
    await loadSessions();
  } catch (e) {
    console.error('Failed to delete session:', e);
  }
}

// ── Chat ─────────────────────────────────────────
async function sendMessage(text) {
  if (!text.trim()) return;

  // Clear input IMMEDIATELY, before any async work
  messageInput.value = '';
  messageInput.style.height = 'auto';
  updateSendButton();
  messageInput.focus();

  if (isStreaming) return;

  // Auto-create session
  if (!currentSessionId) {
    await createSession();
  }

  hideWelcome();
  appendMessage('user', text);

  isStreaming = true;
  sendBtn.style.display = 'none';
  cancelBtn.style.display = 'flex';

  socket.emit('chat', {
    sessionId: currentSessionId,
    message: text,
    model: currentModel,
    persona: currentPersona,
    useTools: toolsToggle.checked,
    useRag: ragToggle.checked,
  });
}

// ── Socket Events ────────────────────────────────
let currentStreamElement = null;
let currentStreamText = '';

socket.on('chat:start', (data) => {
  removeTypingIndicator();
  const msgDiv = document.createElement('div');
  msgDiv.className = 'message assistant';
  msgDiv.innerHTML = `
    <div class="message-avatar" style="border-color: ${data.persona.color}">${data.persona.emoji}</div>
    <div class="message-content"></div>
  `;
  messagesContainer.appendChild(msgDiv);
  currentStreamElement = msgDiv.querySelector('.message-content');
  currentStreamText = '';
  scrollToBottom();
});

socket.on('chat:chunk', (data) => {
  if (currentStreamElement) {
    currentStreamText += data.text;
    currentStreamElement.innerHTML = renderMarkdown(currentStreamText);
    scrollToBottom();
  }
});

socket.on('chat:end', () => {
  currentStreamElement = null;
  currentStreamText = '';
  isStreaming = false;
  cancelBtn.style.display = 'none';
  sendBtn.style.display = 'flex';
  sendBtn.disabled = !messageInput.value.trim();
  loadSessions(); // refresh sidebar titles
});

socket.on('chat:error', (data) => {
  removeTypingIndicator();
  appendMessage(
    'assistant',
    `❌ **Error:** ${data.error}\n\nMake sure Ollama is running: \`ollama serve\``,
  );
  isStreaming = false;
  cancelBtn.style.display = 'none';
  sendBtn.style.display = 'flex';
  sendBtn.disabled = !messageInput.value.trim();
});

// Cancel streaming
function cancelStream() {
  if (!isStreaming) return;
  socket.emit('chat:cancel');
  if (currentStreamElement && currentStreamText) {
    currentStreamText += '\n\n⏹️ *Stopped*';
    currentStreamElement.innerHTML = renderMarkdown(currentStreamText);
  }
  currentStreamElement = null;
  currentStreamText = '';
  isStreaming = false;
  cancelBtn.style.display = 'none';
  sendBtn.style.display = 'flex';
  sendBtn.disabled = !messageInput.value.trim();
  loadSessions();
}

// ── DOM Helpers ──────────────────────────────────
function appendMessage(role, content) {
  const div = document.createElement('div');
  div.className = `message ${role}`;

  const avatar = role === 'user' ? '👤' : '🧠';

  div.innerHTML = `
    <div class="message-avatar">${avatar}</div>
    <div class="message-content">${role === 'user' ? escapeHtml(content) : renderMarkdown(content)}</div>
  `;

  messagesContainer.appendChild(div);
  scrollToBottom();
}

function showTypingIndicator() {
  const existing = messagesContainer.querySelector('.typing-indicator');
  if (existing) return;

  const div = document.createElement('div');
  div.className = 'typing-indicator';
  div.innerHTML = `
    <div class="message-avatar">🧠</div>
    <div class="typing-dots"><span></span><span></span><span></span></div>
  `;
  messagesContainer.appendChild(div);
  scrollToBottom();
}

function removeTypingIndicator() {
  const existing = messagesContainer.querySelector('.typing-indicator');
  if (existing) existing.remove();
}

function clearMessages() {
  messagesContainer.innerHTML = '';
}

function showWelcome() {
  let welcome = messagesContainer.querySelector('.welcome');
  if (!welcome) {
    welcome = document.createElement('div');
    welcome.className = 'welcome';
    welcome.id = 'welcomeScreen';
    welcome.innerHTML = `
      <div class="welcome-icon">🧠</div>
      <h1 class="welcome-title">NovaMind</h1>
      <p class="welcome-sub">Your open-source AI agent. Ask anything.</p>
      <div class="welcome-chips">
        <button class="chip" data-prompt="Explain quantum computing in simple terms">💡 Explain quantum computing</button>
        <button class="chip" data-prompt="Review this code for bugs and improvements">🔍 Code review</button>
        <button class="chip" data-prompt="Help me brainstorm startup ideas in AI">🚀 Brainstorm AI startups</button>
        <button class="chip" data-prompt="Write a Python script to scrape a website">🐍 Python web scraper</button>
      </div>
    `;
    messagesContainer.appendChild(welcome);
    setupChipListeners();
  }
}

function hideWelcome() {
  const welcome = messagesContainer.querySelector('.welcome');
  if (welcome) welcome.remove();
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  });
}

function updateSendButton() {
  sendBtn.disabled = !messageInput.value.trim() || isStreaming;
}

function updateTopbarPersona() {
  const opt = personaSelect.selectedOptions[0];
  topbarPersona.textContent = opt ? opt.textContent : '🧠 NovaMind';
}

function renderMarkdown(text) {
  try {
    return marked.parse(text, { breaks: true, gfm: true });
  } catch {
    return escapeHtml(text);
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ── Event Listeners ──────────────────────────────
function setupEventListeners() {
  // Send message
  sendBtn.addEventListener('click', () => sendMessage(messageInput.value));
  cancelBtn.addEventListener('click', cancelStream);

  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(messageInput.value);
    }
  });

  messageInput.addEventListener('input', () => {
    updateSendButton();
    // Auto-resize
    messageInput.style.height = 'auto';
    messageInput.style.height = Math.min(messageInput.scrollHeight, 160) + 'px';
  });

  // New chat
  newChatBtn.addEventListener('click', createSession);

  // Persona change
  personaSelect.addEventListener('change', () => {
    currentPersona = personaSelect.value;
    updateTopbarPersona();
  });

  // Model change
  modelSelect.addEventListener('change', () => {
    currentModel = modelSelect.value;
    topbarModel.textContent = currentModel;
  });

  // Sidebar toggle
  sidebarToggle.addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
  });

  // Search
  searchInput.addEventListener('input', () => {
    renderSessions(searchInput.value);
  });

  // Settings
  settingsBtn.addEventListener('click', () => {
    settingsModal.classList.add('open');
  });

  closeSettings.addEventListener('click', () => {
    settingsModal.classList.remove('open');
  });

  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      settingsModal.classList.remove('open');
    }
  });

  // RAG upload
  ragUpload.addEventListener('change', async () => {
    const file = ragUpload.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      await fetch('/api/documents', { method: 'POST', body: formData });
      await loadDocuments();
      ragUpload.value = '';
    } catch (e) {
      console.error('Upload failed:', e);
    }
  });

  // Chips
  setupChipListeners();

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isStreaming) {
        cancelStream();
      } else {
        settingsModal.classList.remove('open');
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
      e.preventDefault();
      createSession();
    }
  });
}

function setupChipListeners() {
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const prompt = chip.dataset.prompt;
      messageInput.value = prompt;
      updateSendButton();
      sendMessage(prompt);
    });
  });
}

// ── Start ────────────────────────────────────────
init();
