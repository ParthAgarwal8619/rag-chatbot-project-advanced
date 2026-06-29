// --- State Variables ---
let groqApiKey = localStorage.getItem('groq_api_key') || '';
let useRAG = true;
let voiceEnabled = false;
let chatHistory = [];
let isListening = false;
let isSpeaking = false;
let currentSpeakerUtterance = null;

// Chat Sessions State
let sessions = [];
let currentSessionId = '';

// Speech APIs
let recognition = null;
let synth = window.speechSynthesis;
let selectedVoice = null;

// Waveform Animation Phase
let wavePhase = 0;
let waveAnimFrame = null;

// --- DOM Selection ---
const keyInput = document.getElementById('groq-key-input');
const toggleKeyBtn = document.getElementById('toggle-key-visibility');
const modelSelect = document.getElementById('model-select');

const uploadZone = document.getElementById('upload-zone');
const fileInput = document.getElementById('file-input');
const documentList = document.getElementById('document-list');
const fileCountSpan = document.getElementById('file-count');

const voiceToggle = document.getElementById('voice-tts-toggle');
const voiceSelectGroup = document.getElementById('voice-selection-group');
const voiceSelect = document.getElementById('voice-select');

const ragStatusBadge = document.getElementById('rag-status-badge');
const toggleRagBtn = document.getElementById('toggle-rag-btn');
const clearChatBtn = document.getElementById('clear-chat-btn');
const chatHistoryContainer = document.getElementById('chat-history');

const chatTextarea = document.getElementById('chat-textarea');
const micBtn = document.getElementById('mic-btn');
const imgGenBtn = document.getElementById('img-gen-btn');
const sendBtn = document.getElementById('send-btn');

const waveformContainer = document.getElementById('waveform-container');
const waveformCanvas = document.getElementById('waveform-canvas');
const waveformText = document.getElementById('waveform-text');

// Sessions DOM
const sessionsListContainer = document.getElementById('sessions-list');
const newChatBtn = document.getElementById('new-chat-btn');

// Responsive Sidebar DOM
const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const sidebar = document.querySelector('.sidebar');

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
  // Load saved key
  if (groqApiKey) {
    keyInput.value = groqApiKey;
    checkServerStatus();
  }

  // Load documents list
  loadDocuments();

  // Load Chat Sessions History
  initChatSessions();

  // Initialize Speech Recognition
  initSpeechRecognition();

  // Populate TTS Voices
  initVoices();

  // Set up event listeners
  setupEventListeners();
});

// --- API Key & Status Check ---
function checkServerStatus() {
  fetch('/api/status')
    .then(res => res.json())
    .then(data => {
      console.log("Server Status Checked:", data);
      const statusDot = document.querySelector('.status-dot');
      const statusText = document.querySelector('.status-text');
      if (data.status === 'online') {
        statusDot.className = 'status-dot online';
        statusText.textContent = `Embedding Engine: Local (${data.embeddingEngine})`;
      }
    })
    .catch(err => {
      console.warn("Could not reach status endpoint", err);
    });
}

// --- Chat Sessions Management ---
function initChatSessions() {
  try {
    const savedSessions = localStorage.getItem('aethermind_sessions');
    if (savedSessions) {
      sessions = JSON.parse(savedSessions);
    }
  } catch (err) {
    console.error("Failed to parse saved chat sessions:", err);
    sessions = [];
  }

  // Create default first session if list is empty
  if (sessions.length === 0) {
    const defaultSession = {
      id: Date.now().toString(),
      title: 'Default Conversation',
      messages: [],
      useRAG: true
    };
    sessions.push(defaultSession);
    saveSessions();
  }

  // Set current active session to the first one in the list
  const activeSessionId = localStorage.getItem('aethermind_active_session');
  const sessionExists = sessions.some(s => s.id === activeSessionId);
  
  if (activeSessionId && sessionExists) {
    currentSessionId = activeSessionId;
  } else {
    currentSessionId = sessions[0].id;
    localStorage.setItem('aethermind_active_session', currentSessionId);
  }

  // Switch to this session to trigger render
  loadSession(currentSessionId);
}

function saveSessions() {
  localStorage.setItem('aethermind_sessions', JSON.stringify(sessions));
}

function loadSession(id) {
  const session = sessions.find(s => s.id === id);
  if (!session) return;

  currentSessionId = id;
  localStorage.setItem('aethermind_active_session', id);
  
  chatHistory = session.messages || [];
  useRAG = session.hasOwnProperty('useRAG') ? session.useRAG : true;

  // Sync RAG toggle state
  if (useRAG) {
    toggleRagBtn.classList.add('active-state');
    ragStatusBadge.className = 'rag-indicator active';
    ragStatusBadge.querySelector('.indicator-text').textContent = 'Knowledge Retrieval Enabled';
  } else {
    toggleRagBtn.classList.remove('active-state');
    ragStatusBadge.className = 'rag-indicator';
    ragStatusBadge.querySelector('.indicator-text').textContent = 'Knowledge Retrieval Disabled';
  }

  // Render sidebar session list
  renderSessionsList();

  // Render chat messages
  renderSessionMessages(chatHistory);

  // Close mobile sidebar on session load
  if (sidebar) sidebar.classList.remove('open');
  if (sidebarBackdrop) sidebarBackdrop.classList.remove('active');
}

function startNewChat() {
  stopSpeaking();
  
  const newSession = {
    id: Date.now().toString(),
    title: 'New Conversation',
    messages: [],
    useRAG: useRAG // inherit active retrieval choice
  };

  sessions.unshift(newSession); // add to top of list
  saveSessions();
  
  loadSession(newSession.id);
}

function deleteSession(id) {
  if (sessions.length <= 1) {
    alert("You must keep at least one active conversation session.");
    return;
  }
  
  const session = sessions.find(s => s.id === id);
  if (!confirm(`Are you sure you want to delete the chat "${session.title}"?`)) return;

  stopSpeaking();
  sessions = sessions.filter(s => s.id !== id);
  saveSessions();

  // If we deleted the active one, switch to the first remaining one
  if (currentSessionId === id) {
    loadSession(sessions[0].id);
  } else {
    renderSessionsList();
  }
}

function updateCurrentSessionMessages() {
  const session = sessions.find(s => s.id === currentSessionId);
  if (session) {
    session.messages = chatHistory;
    session.useRAG = useRAG;
    saveSessions();
  }
}

function renderSessionsList() {
  sessionsListContainer.innerHTML = '';
  
  sessions.forEach(session => {
    const item = document.createElement('div');
    item.className = `session-item ${session.id === currentSessionId ? 'active' : ''}`;
    
    // Switch on click
    item.addEventListener('click', (e) => {
      // Don't switch if clicking the delete icon
      if (!e.target.closest('.delete-session-btn')) {
        loadSession(session.id);
      }
    });

    item.innerHTML = `
      <div class="session-info">
        <i data-lucide="message-square" class="session-icon"></i>
        <span class="session-title-text" title="${session.title}">${session.title}</span>
      </div>
      <button class="delete-session-btn" title="Delete conversation">
        <i data-lucide="trash-2"></i>
      </button>
    `;

    // Attach deletion
    item.querySelector('.delete-session-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteSession(session.id);
    });

    sessionsListContainer.appendChild(item);
  });

  lucide.createIcons();
}

function renderSessionMessages(messages) {
  chatHistoryContainer.innerHTML = '';
  
  if (messages.length === 0) {
    chatHistoryContainer.innerHTML = `
      <div class="message-wrapper bot">
        <div class="bot-avatar">
          <i data-lucide="sparkles"></i>
        </div>
        <div class="message-bubble glass-panel">
          <div class="message-content">
            <p>Welcome to <strong>AetherMind</strong>! I am your advanced AI RAG Chatbot, personal knowledge assistant, and voice companion.</p>
            <p>How it works:</p>
            <ol>
              <li><strong>Add Knowledge:</strong> Upload text files, PDFs, or Markdown documents in the sidebar. We index and chunk them locally in your browser/server.</li>
              <li><strong>Smart Queries (RAG):</strong> Toggle <strong>"Use Documents"</strong> on. When you ask a question, I will retrieve the exact matching chunks, formulate the perfect answer, and link to the source files.</li>
              <li><strong>Voice Commands:</strong> Enable the **Voice Assistant** option and use the microphone button in the input bar to speak to me hands-free. I'll read responses aloud!</li>
            </ol>
            <p><em>To begin, configure your Groq API Key in the sidebar.</em></p>
          </div>
          <div class="message-time">Just now</div>
        </div>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  messages.forEach(msg => {
    // If it's a stored image prompt
    if (msg.role === 'assistant' && msg.content.startsWith('__IMAGE_PROMPT___:')) {
      const payloadStr = msg.content.substring(18);
      const parts = payloadStr.split('::');
      const promptText = parts[0];
      const seed = parts[1] || Math.floor(Math.random() * 1000000);
      appendImageMessage('bot', promptText, seed, false);
    } else {
      appendMessage(msg.role === 'assistant' ? 'bot' : 'user', msg.content, msg.sources);
    }
  });

  scrollToBottom();
}

// --- Event Listeners ---
function setupEventListeners() {
  // API Key inputs
  keyInput.addEventListener('input', (e) => {
    groqApiKey = e.target.value.trim();
    localStorage.setItem('groq_api_key', groqApiKey);
  });

  toggleKeyBtn.addEventListener('click', () => {
    const isPassword = keyInput.type === 'password';
    keyInput.type = isPassword ? 'text' : 'password';
    toggleKeyBtn.innerHTML = isPassword ? '<i data-lucide="eye-off"></i>' : '<i data-lucide="eye"></i>';
    lucide.createIcons();
  });

  // Uploader interaction
  uploadZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleFileUpload(e.target.files[0]);
    }
  });

  // Drag & drop events
  ['dragenter', 'dragover'].forEach(eventName => {
    uploadZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      uploadZone.classList.add('dragover');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    uploadZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      uploadZone.classList.remove('dragover');
      if (eventName === 'drop' && e.dataTransfer.files.length > 0) {
        handleFileUpload(e.dataTransfer.files[0]);
      }
    }, false);
  });

  // RAG Option toggle
  toggleRagBtn.addEventListener('click', () => {
    useRAG = !useRAG;
    if (useRAG) {
      toggleRagBtn.classList.add('active-state');
      ragStatusBadge.className = 'rag-indicator active';
      ragStatusBadge.querySelector('.indicator-text').textContent = 'Knowledge Retrieval Enabled';
    } else {
      toggleRagBtn.classList.remove('active-state');
      ragStatusBadge.className = 'rag-indicator';
      ragStatusBadge.querySelector('.indicator-text').textContent = 'Knowledge Retrieval Disabled';
    }
    updateCurrentSessionMessages();
  });

  // New Chat session trigger
  newChatBtn.addEventListener('click', startNewChat);

  // Clear Chat History
  clearChatBtn.addEventListener('click', () => {
    if (!confirm("Are you sure you want to clear this chat history? This cannot be undone.")) return;
    chatHistory = [];
    updateCurrentSessionMessages();
    renderSessionMessages([]);
  });

  // Voice Assistant speech readout toggle
  voiceToggle.addEventListener('change', (e) => {
    voiceEnabled = e.target.checked;
    voiceSelectGroup.style.display = voiceEnabled ? 'block' : 'none';
    if (!voiceEnabled && isSpeaking) {
      stopSpeaking();
    }
  });

  voiceSelect.addEventListener('change', () => {
    const voices = synth.getVoices();
    selectedVoice = voices.find(v => v.name === voiceSelect.value);
  });

  // Mic Button press
  micBtn.addEventListener('click', toggleSpeechRecognition);

  // Image Generation Button press (Prepend command prefix)
  imgGenBtn.addEventListener('click', () => {
    const val = chatTextarea.value.trim();
    if (val.startsWith('/image ')) {
      // Already prefixed
    } else {
      chatTextarea.value = `/image ${val}`;
    }
    chatTextarea.focus();
    // trigger autoexpand
    chatTextarea.dispatchEvent(new Event('input'));
  });

  // Send Message interactions
  sendBtn.addEventListener('click', handleSendMessage);
  chatTextarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  });

  // Mobile Sidebar Toggle
  if (sidebarToggleBtn) {
    sidebarToggleBtn.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      sidebarBackdrop.classList.toggle('active');
    });
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', () => {
      sidebar.classList.remove('open');
      sidebarBackdrop.classList.remove('active');
    });
  }
}

// --- Voice Recognition (STT) ---
function initSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    console.warn("Web Speech Recognition API not supported in this browser.");
    micBtn.style.display = 'none';
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = 'en-US';

  recognition.onstart = () => {
    isListening = true;
    micBtn.classList.add('listening');
    waveformText.textContent = "Listening to your question...";
    waveformContainer.style.display = 'flex';
    startWaveAnimation('listening');
    if (isSpeaking) {
      stopSpeaking();
    }
  };

  recognition.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    chatTextarea.value = transcript;
    console.log("Speech recognized:", transcript);
  };

  recognition.onerror = (e) => {
    console.error("Speech recognition error:", e.error);
    stopWaveAnimation();
    waveformContainer.style.display = 'none';
    isListening = false;
    micBtn.classList.remove('listening');
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.classList.remove('listening');
    
    // Automatically submit message if speech was loaded
    if (chatTextarea.value.trim().length > 0) {
      waveformContainer.style.display = 'none';
      stopWaveAnimation();
      handleSendMessage();
    } else {
      setTimeout(() => {
        if (!isSpeaking) {
          waveformContainer.style.display = 'none';
          stopWaveAnimation();
        }
      }, 1000);
    }
  };
}

function toggleSpeechRecognition() {
  if (!recognition) return;
  if (isListening) {
    recognition.stop();
  } else {
    recognition.start();
  }
}

// --- Voice Synthesis (TTS) ---
function initVoices() {
  if (!synth) return;
  
  const populateList = () => {
    const voices = synth.getVoices();
    voiceSelect.innerHTML = '';
    
    voices.forEach(voice => {
      const option = document.createElement('option');
      option.value = voice.name;
      option.textContent = `${voice.name} (${voice.lang})`;
      
      // Default choice selection
      if (voice.default || voice.lang === 'en-US' && !selectedVoice) {
        option.selected = true;
        selectedVoice = voice;
      }
      voiceSelect.appendChild(option);
    });
  };

  populateList();
  if (synth.onvoiceschanged !== undefined) {
    synth.onvoiceschanged = populateList;
  }
}

function speakText(text) {
  if (!synth || !voiceEnabled) return;

  stopSpeaking(); // Stop anything current

  // Clean text from citations like [Source 1] so it doesn't read them awkwardly
  const cleanSpeechText = text.replace(/\[Source \d+\]/gi, '').trim();

  currentSpeakerUtterance = new SpeechSynthesisUtterance(cleanSpeechText);
  if (selectedVoice) {
    currentSpeakerUtterance.voice = selectedVoice;
  }

  currentSpeakerUtterance.onstart = () => {
    isSpeaking = true;
    waveformText.textContent = "Speaking response...";
    waveformContainer.style.display = 'flex';
    startWaveAnimation('speaking');
  };

  currentSpeakerUtterance.onend = () => {
    isSpeaking = false;
    waveformContainer.style.display = 'none';
    stopWaveAnimation();
    currentSpeakerUtterance = null;
  };

  currentSpeakerUtterance.onerror = (err) => {
    console.error("TTS speech error:", err);
    isSpeaking = false;
    waveformContainer.style.display = 'none';
    stopWaveAnimation();
    currentSpeakerUtterance = null;
  };

  synth.speak(currentSpeakerUtterance);
}

function stopSpeaking() {
  if (synth && synth.speaking) {
    synth.cancel();
  }
  isSpeaking = false;
  stopWaveAnimation();
}

// --- Simulated Waveform Visualizer ---
function startWaveAnimation(mode) {
  if (waveAnimFrame) {
    cancelAnimationFrame(waveAnimFrame);
  }

  waveformCanvas.width = waveformCanvas.offsetWidth;
  waveformCanvas.height = waveformCanvas.offsetHeight;

  function draw() {
    const ctx = waveformCanvas.getContext('2d');
    const width = waveformCanvas.width;
    const height = waveformCanvas.height;

    ctx.clearRect(0, 0, width, height);

    const lines = 3;
    const baseAmp = mode === 'listening' ? 10 : 22;
    const speed = mode === 'listening' ? 0.16 : 0.07;
    
    wavePhase += speed;
    ctx.lineWidth = 2.5;

    for (let i = 0; i < lines; i++) {
      ctx.beginPath();
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, 'rgba(6, 7, 10, 0)');
      
      if (mode === 'listening') {
        grad.addColorStop(0.5, i === 0 ? '#00f2fe' : i === 1 ? '#00b4db' : 'rgba(255, 255, 255, 0.7)');
      } else {
        grad.addColorStop(0.5, i === 0 ? '#9d4edd' : i === 1 ? '#00f2fe' : 'rgba(255, 255, 255, 0.7)');
      }
      
      grad.addColorStop(1, 'rgba(6, 7, 10, 0)');
      ctx.strokeStyle = grad;

      for (let x = 0; x < width; x++) {
        const bell = Math.sin((x / width) * Math.PI); // Tapers lines at boundaries
        const amplitude = baseAmp * bell * (1 + 0.35 * Math.sin(wavePhase * 0.4 + i));
        const frequency = (2 * Math.PI) / (width / (mode === 'listening' ? 3.5 : 2.2));
        
        const y = height / 2 + Math.sin(x * frequency + wavePhase + i * (Math.PI / 2.5)) * amplitude;

        if (x === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    waveAnimFrame = requestAnimationFrame(draw);
  }

  draw();
}

function stopWaveAnimation() {
  if (waveAnimFrame) {
    cancelAnimationFrame(waveAnimFrame);
    waveAnimFrame = null;
  }
  const ctx = waveformCanvas.getContext('2d');
  ctx.clearRect(0, 0, waveformCanvas.width, waveformCanvas.height);
}

// --- Document Handlers (File uploading and list) ---
function loadDocuments() {
  fetch('/api/documents')
    .then(res => res.json())
    .then(docs => {
      renderDocumentList(docs);
    })
    .catch(err => {
      console.error("Error listing documents:", err);
    });
}

function renderDocumentList(docs) {
  const keys = Object.keys(docs);
  fileCountSpan.textContent = keys.length;

  if (keys.length === 0) {
    documentList.innerHTML = `
      <div class="empty-docs-state">
        <i data-lucide="folder-open" class="empty-icon"></i>
        <p>No documents uploaded yet. Upload files to enable local RAG features.</p>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  documentList.innerHTML = '';
  keys.forEach(filename => {
    const doc = docs[filename];
    const sizeKB = (doc.size / 1024).toFixed(1);
    
    const docItem = document.createElement('div');
    docItem.className = 'document-item';
    docItem.innerHTML = `
      <div class="doc-info">
        <i data-lucide="file-text" class="doc-icon"></i>
        <div style="overflow: hidden;">
          <div class="doc-name" title="${filename}">${filename}</div>
          <div class="doc-meta">${sizeKB} KB • ${doc.chunkCount} chunks</div>
        </div>
      </div>
      <button class="delete-doc-btn" data-filename="${filename}" title="Remove file">
        <i data-lucide="trash-2"></i>
      </button>
    `;
    
    // Attach deletion action
    docItem.querySelector('.delete-doc-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      handleDeleteFile(filename);
    });

    documentList.appendChild(docItem);
  });

  lucide.createIcons();
}

async function handleFileUpload(file) {
  // Show uploading status visual in sidebar
  const originalHTML = uploadZone.innerHTML;
  uploadZone.style.pointerEvents = 'none';
  uploadZone.innerHTML = `
    <div class="skeleton-line" style="width: 80%; margin: 8px auto;"></div>
    <p class="upload-text" style="color: var(--accent-cyan);">Indexing "${file.name}"...</p>
    <p class="upload-subtext">Running local embedding pipeline</p>
  `;

  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData
    });
    
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to upload file.');

    console.log("Uploaded successfully:", data);
    loadDocuments();
  } catch (err) {
    alert(`Upload failed: ${err.message}`);
  } finally {
    uploadZone.style.pointerEvents = 'auto';
    uploadZone.innerHTML = originalHTML;
    lucide.createIcons();
  }
}

async function handleDeleteFile(filename) {
  if (!confirm(`Are you sure you want to delete "${filename}" from the Knowledge Base?`)) return;

  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(filename)}`, {
      method: 'DELETE'
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to delete.');

    loadDocuments();
  } catch (err) {
    alert(`Deletion failed: ${err.message}`);
  }
}

// --- Chat Completion Logic ---
async function handleSendMessage() {
  const query = chatTextarea.value.trim();
  if (!query) return;

  // Intercept Image Generation Command
  if (query.startsWith('/image ')) {
    const prompt = query.substring(7).trim();
    if (prompt) {
      chatTextarea.value = '';
      chatTextarea.style.height = 'auto';
      generateImageInChat(prompt);
      return;
    }
  }

  if (!groqApiKey) {
    alert("Please enter a Groq API Key in the sidebar settings first.");
    keyInput.focus();
    return;
  }

  // Clear inputs and block actions
  chatTextarea.value = '';
  chatTextarea.style.height = 'auto'; // reset height
  chatTextarea.disabled = true;
  sendBtn.disabled = true;
  micBtn.disabled = true;

  // Add User Message bubble
  appendMessage('user', query);

  // Add Loading Bot message bubble
  const loadingBubbleId = appendLoadingMessage();

  // Prepare full payload history
  const userMsg = { role: 'user', content: query };
  chatHistory.push(userMsg);

  // Auto-title conversation if this was the first message
  const session = sessions.find(s => s.id === currentSessionId);
  if (session && (session.messages.length === 0 || session.title === 'New Conversation' || session.title === 'Default Conversation')) {
    let cleanTitle = query.trim();
    if (cleanTitle.length > 22) {
      cleanTitle = cleanTitle.substring(0, 20) + '...';
    }
    session.title = cleanTitle;
  }
  
  updateCurrentSessionMessages();
  renderSessionsList();
  
  const payload = {
    messages: chatHistory,
    useRAG: useRAG,
    model: modelSelect.value
  };

  try {
    const res = await fetch('/api/query', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${groqApiKey}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    
    // Remove loading placeholder
    removeMessageElement(loadingBubbleId);

    if (!res.ok) {
      throw new Error(data.error || 'Communication error.');
    }

    // Append response bubble
    appendMessage('bot', data.answer, data.sources);
    
    // Add bot message to active session history
    chatHistory.push({ role: 'assistant', content: data.answer, sources: data.sources });
    updateCurrentSessionMessages();

    // Speak response if voice assistant is active
    if (voiceEnabled) {
      speakText(data.answer);
    }

  } catch (err) {
    console.error("Chat Query Error:", err);
    removeMessageElement(loadingBubbleId);
    appendMessage('bot', `⚠️ **Error generating response:** ${err.message}`);
  } finally {
    chatTextarea.disabled = false;
    sendBtn.disabled = false;
    micBtn.disabled = false;
    chatTextarea.focus();
  }
}

// --- AI Image Generator (via server -> Pollinations AI) ---
async function generateImageInChat(promptText) {
  // Add User bubble
  appendMessage('user', `/image ${promptText}`);

  // Save to session history early
  chatHistory.push({ role: 'user', content: `/image ${promptText}` });
  const session = sessions.find(s => s.id === currentSessionId);
  if (session && (session.messages.length === 0 || session.title === 'New Conversation' || session.title === 'Default Conversation')) {
    let cleanTitle = `🎨 ${promptText.trim()}`;
    if (cleanTitle.length > 22) cleanTitle = cleanTitle.substring(0, 20) + '...';
    session.title = cleanTitle;
  }
  updateCurrentSessionMessages();
  renderSessionsList();

  // Create bot bubble with loading state
  const { wrapper, imgEl, loaderEl, loaderText, actionsBar } = appendImageMessageSkeleton(promptText);

  try {
    loaderText.textContent = '⏳ Creating artwork via Pollinations AI...';

    const res = await fetch('/api/generate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: promptText })
    });

    const data = await res.json();

    if (!res.ok || !data.imageUrl) {
      throw new Error(data.error || 'Image generation failed.');
    }

    // Show the generated image
    const finalUrl = data.imageUrl;
    const proxiedUrl = `/api/proxy-image?url=${encodeURIComponent(finalUrl)}`;
    
    imgEl.src = finalUrl;
    imgEl.onload = () => {
      imgEl.classList.add('loaded');
      loaderEl.style.display = 'none';
      actionsBar.style.display = 'flex';

      // Wire up buttons
      actionsBar.querySelector('.open-tab-action').addEventListener('click', () => {
        window.open(finalUrl, '_blank');
      });

      actionsBar.querySelector('.download-action').addEventListener('click', async () => {
        const btn = actionsBar.querySelector('.download-action');
        btn.innerHTML = `<i data-lucide="loader" style="animation: spin 1.5s linear infinite;"></i> Downloading...`;
        lucide.createIcons();
        try {
          const response = await fetch(proxiedUrl);
          const blob = await response.blob();
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = `${promptText.replace(/[^\w\s-]/g, '').substring(0, 25).trim().replace(/\s+/g, '_')}_art.jpg`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(blobUrl);
          btn.innerHTML = `<i data-lucide="check"></i> Saved!`;
          lucide.createIcons();
          setTimeout(() => { btn.innerHTML = `<i data-lucide="download"></i> Save Image`; lucide.createIcons(); }, 2000);
        } catch (err) {
          window.open(finalUrl, '_blank');
        }
      });
      lucide.createIcons();
    };

    imgEl.onerror = () => {
      loaderEl.innerHTML = `
        <i data-lucide="alert-circle" style="color: var(--accent-red); animation: none;"></i>
        <span style="color: var(--accent-red); font-size: 0.75rem;">Image URL failed to load. <a href="${finalUrl}" target="_blank" style="color:var(--accent-cyan);">Open directly</a></span>
      `;
      lucide.createIcons();
    };

    // Save to history with seed
    chatHistory.push({ role: 'assistant', content: `__IMAGE_PROMPT___:${promptText}::${data.seed || 12345}` });
    updateCurrentSessionMessages();

  } catch (err) {
    loaderEl.innerHTML = `
      <i data-lucide="alert-circle" style="color: var(--accent-red); animation: none;"></i>
      <span style="color: var(--accent-red); font-size: 0.8rem;">❌ ${err.message}</span>
    `;
    lucide.createIcons();

    // Still save failed attempt to history
    chatHistory.push({ role: 'assistant', content: `__IMAGE_PROMPT___:${promptText}::0` });
    updateCurrentSessionMessages();
  }
}

function appendImageMessageSkeleton(promptText) {
  const wrapper = document.createElement('div');
  wrapper.className = 'message-wrapper bot';

  const avatar = document.createElement('div');
  avatar.className = 'bot-avatar';
  avatar.innerHTML = '<i data-lucide="sparkles"></i>';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble glass-panel';

  const content = document.createElement('div');
  content.className = 'message-content';
  content.innerHTML = `<p>🎨 <strong>AI generated art</strong> for prompt: <em>"${promptText}"</em></p>`;

  const imgContainer = document.createElement('div');
  imgContainer.className = 'image-generation-container';

  const imgWrapper = document.createElement('div');
  imgWrapper.className = 'generated-image-wrapper';

  const loaderEl = document.createElement('div');
  loaderEl.className = 'image-loader';
  loaderEl.innerHTML = `<i data-lucide="loader"></i>`;

  const loaderText = document.createElement('span');
  loaderText.style.cssText = 'font-size: 0.72rem; color: var(--text-muted); text-align: center; padding: 0 10px;';
  loaderText.textContent = 'Generating...';
  loaderEl.appendChild(loaderText);

  const imgEl = document.createElement('img');
  imgEl.className = 'generated-image';
  imgEl.alt = promptText;

  imgWrapper.appendChild(loaderEl);
  imgWrapper.appendChild(imgEl);

  const actionsBar = document.createElement('div');
  actionsBar.className = 'image-actions-bar';
  actionsBar.style.display = 'none';
  actionsBar.innerHTML = `
    <button class="image-download-btn download-action">
      <i data-lucide="download"></i> Save Image
    </button>
    <button class="image-download-btn open-tab-action">
      <i data-lucide="external-link"></i> Fullsize
    </button>
  `;

  imgContainer.appendChild(imgWrapper);
  imgContainer.appendChild(actionsBar);

  const time = document.createElement('div');
  time.className = 'message-time';
  time.textContent = getFormattedTime();

  bubble.appendChild(content);
  bubble.appendChild(imgContainer);
  bubble.appendChild(time);

  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);
  chatHistoryContainer.appendChild(wrapper);
  lucide.createIcons();
  scrollToBottom();

  return { wrapper, imgEl, loaderEl, loaderText, actionsBar };
}

function appendImageMessage(role, promptText, seed, addToHistory = false) {
  const wrapper = document.createElement('div');
  wrapper.className = 'message-wrapper bot';

  const avatar = document.createElement('div');
  avatar.className = 'bot-avatar';
  avatar.innerHTML = '<i data-lucide="sparkles"></i>';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble glass-panel';

  const content = document.createElement('div');
  content.className = 'message-content';
  content.innerHTML = `<p>🎨 <strong>AI generated art</strong> matching prompt: <em>"${promptText}"</em></p>`;

  // Use pollinations AI generator URL
  const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(promptText)}?width=512&height=512&seed=${seed}&nologo=true`;
  const proxiedUrl = `/api/proxy-image?url=${encodeURIComponent(imageUrl)}`;

  const imgContainer = document.createElement('div');
  imgContainer.className = 'image-generation-container';
  imgContainer.innerHTML = `
    <div class="generated-image-wrapper">
      <div class="image-loader">
        <i data-lucide="loader"></i>
        <span>Creating artwork...</span>
      </div>
      <img src="${imageUrl}" class="generated-image" alt="${promptText}">
    </div>
    <div class="image-actions-bar">
      <button class="image-download-btn download-action">
        <i data-lucide="download"></i> Save Image
      </button>
      <button class="image-download-btn open-tab-action">
        <i data-lucide="external-link"></i> Fullsize
      </button>
    </div>
  `;

  const imgEl = imgContainer.querySelector('.generated-image');
  const loaderEl = imgContainer.querySelector('.image-loader');
  
  imgEl.onload = () => {
    imgEl.classList.add('loaded');
    loaderEl.style.display = 'none';
  };

  imgEl.onerror = () => {
    loaderEl.innerHTML = `
      <i data-lucide="alert-circle" style="color: var(--accent-red); animation: none;"></i>
      <span style="color: var(--accent-red); font-size: 0.75rem;">Failed to load art.</span>
    `;
    lucide.createIcons();
  };

  // Open Full Size image tab
  imgContainer.querySelector('.open-tab-action').addEventListener('click', () => {
    window.open(imageUrl, '_blank');
  });

  // Blob save action
  imgContainer.querySelector('.download-action').addEventListener('click', async () => {
    try {
      const btn = imgContainer.querySelector('.download-action');
      btn.innerHTML = `<i data-lucide="loader" style="animation: spin 1.5s linear infinite;"></i> Downloading...`;
      lucide.createIcons();
      
      const response = await fetch(proxiedUrl);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${promptText.replace(/[^\w\s-]/g, '').substring(0, 25).trim().replace(/\s+/g, '_')}_art.jpg`;
      document.body.appendChild(link);
      link.click();
      
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
      
      btn.innerHTML = `<i data-lucide="check"></i> Saved!`;
      lucide.createIcons();
      setTimeout(() => {
        btn.innerHTML = `<i data-lucide="download"></i> Save Image`;
        lucide.createIcons();
      }, 2000);
    } catch (err) {
      console.error(err);
      window.open(imageUrl, '_blank'); // fallback
    }
  });

  bubble.appendChild(content);
  bubble.appendChild(imgContainer);

  const time = document.createElement('div');
  time.className = 'message-time';
  time.textContent = getFormattedTime();
  bubble.appendChild(time);

  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);

  chatHistoryContainer.appendChild(wrapper);
  lucide.createIcons();
  scrollToBottom();

  if (addToHistory) {
    const userMsg = { role: 'user', content: `/image ${promptText}` };
    chatHistory.push(userMsg);
    
    // Auto-title conversation if this was the first message
    const session = sessions.find(s => s.id === currentSessionId);
    if (session && (session.messages.length === 0 || session.title === 'New Conversation' || session.title === 'Default Conversation')) {
      let cleanTitle = `🎨 ${promptText.trim()}`;
      if (cleanTitle.length > 22) {
        cleanTitle = cleanTitle.substring(0, 20) + '...';
      }
      session.title = cleanTitle;
    }
    
    chatHistory.push({ role: 'assistant', content: `__IMAGE_PROMPT___:${promptText}::${seed}` });
    updateCurrentSessionMessages();
    renderSessionsList();
  }
}

// --- DOM Message Appending Helpers ---
function appendMessage(role, text, sources = []) {
  const wrapper = document.createElement('div');
  wrapper.className = `message-wrapper ${role}`;

  const avatar = document.createElement('div');
  avatar.className = `${role}-avatar`;
  avatar.innerHTML = role === 'user' ? '<i data-lucide="user"></i>' : '<i data-lucide="sparkles"></i>';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble glass-panel';

  const content = document.createElement('div');
  content.className = 'message-content';
  content.innerHTML = parseMarkdown(text);
  bubble.appendChild(content);

  // If source files exist, render expandable attributions
  if (role === 'bot' && sources && sources.length > 0) {
    const sourcesContainer = document.createElement('div');
    sourcesContainer.className = 'sources-container';
    
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'sources-toggle';
    toggleBtn.innerHTML = `<i data-lucide="chevron-right"></i> Sources used (${sources.length})`;
    
    const list = document.createElement('div');
    list.className = 'sources-list';
    
    sources.forEach((src, index) => {
      const badge = document.createElement('div');
      badge.className = 'source-badge';
      badge.innerHTML = `
        <div class="source-badge-header">
          <i data-lucide="file-check"></i> [Source ${index + 1}] File: ${src.filename}
        </div>
        <div class="source-snippet">"${src.text}"</div>
      `;
      list.appendChild(badge);
    });

    // Toggle logic
    toggleBtn.addEventListener('click', () => {
      const isOpen = list.style.display === 'flex';
      list.style.display = isOpen ? 'none' : 'flex';
      toggleBtn.classList.toggle('open', !isOpen);
      toggleBtn.innerHTML = isOpen 
        ? `<i data-lucide="chevron-right"></i> Sources used (${sources.length})` 
        : `<i data-lucide="chevron-down"></i> Sources used (${sources.length})`;
      lucide.createIcons();
    });

    sourcesContainer.appendChild(toggleBtn);
    sourcesContainer.appendChild(list);
    bubble.appendChild(sourcesContainer);
  }

  const time = document.createElement('div');
  time.className = 'message-time';
  time.textContent = getFormattedTime();
  bubble.appendChild(time);

  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);

  chatHistoryContainer.appendChild(wrapper);
  lucide.createIcons();
  scrollToBottom();
}

function getFormattedTime() {
  const date = new Date();
  let hours = date.getHours();
  let minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12; // 0 hour is 12
  minutes = minutes < 10 ? '0' + minutes : minutes;
  return `${hours}:${minutes} ${ampm}`;
}

function appendLoadingMessage() {
  const tempId = `loading-${Date.now()}`;
  
  const wrapper = document.createElement('div');
  wrapper.className = 'message-wrapper bot';
  wrapper.id = tempId;

  const avatar = document.createElement('div');
  avatar.className = 'bot-avatar';
  avatar.innerHTML = '<i data-lucide="sparkles"></i>';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble glass-panel';

  const content = document.createElement('div');
  content.className = 'message-content';
  content.style.width = '240px';
  content.innerHTML = `
    <div class="skeleton-line" style="width: 90%;"></div>
    <div class="skeleton-line" style="width: 100%;"></div>
    <div class="skeleton-line" style="width: 70%;"></div>
  `;
  
  bubble.appendChild(content);
  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);

  chatHistoryContainer.appendChild(wrapper);
  lucide.createIcons();
  scrollToBottom();

  return tempId;
}

function removeMessageElement(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

// --- Text Utility Utilities ---
function parseMarkdown(text) {
  const lines = text.split('\n');
  let result = [];
  let inList = false;

  for (let line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (!inList) {
        result.push('<ul>');
        inList = true;
      }
      result.push(`<li>${formatInline(trimmed.substring(2))}</li>`);
    } else {
      if (inList) {
        result.push('</ul>');
        inList = false;
      }
      if (trimmed === '') {
        result.push('<br>');
        continue;
      }
      
      // Check for numbered lists
      const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
      if (numMatch) {
        result.push(`<p><strong>${numMatch[1]}.</strong> ${formatInline(numMatch[2])}</p>`);
      } else {
        result.push(`<p>${formatInline(trimmed)}</p>`);
      }
    }
  }
  
  if (inList) result.push('</ul>');
  return result.join('');
}

// Inline formatting helper
function formatInline(text) {
  return text
    // escape HTML tags slightly to prevent scripts running
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // bold text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    // italic text
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    // inline code block
    .replace(/`(.*?)`/g, '<code>$1</code>')
    // citation refs
    .replace(/\[Source (\d+)\]/gi, '<span class="badge" style="background: rgba(0,242,254,0.1); border: 1px solid rgba(0,242,254,0.3); color: var(--accent-cyan); cursor: pointer;" title="See source index $1">[$1]</span>');
}

function scrollToBottom() {
  setTimeout(() => {
    chatHistoryContainer.scrollTo({
      top: chatHistoryContainer.scrollHeight,
      behavior: 'smooth'
    });
  }, 60);
}

// Auto-expand textarea on text typing
chatTextarea.addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = (this.scrollHeight - 10) + 'px';
});
