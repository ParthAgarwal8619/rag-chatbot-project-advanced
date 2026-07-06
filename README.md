# 🧠 AetherMind — Advanced RAG Chatbot

A powerful, full-stack **Retrieval-Augmented Generation (RAG)** chatbot with:
- 🗂️ **Personal Knowledge Assistant** — Upload PDFs, TXTs, MDs and chat with your documents
- 🎤 **Voice Assistant** — Browser-native Speech-to-Text and Text-to-Speech
- 🎨 **AI Image Generation** — Free via AI Horde (Stable Diffusion, no key needed)
- 📚 **Chat History** — Multiple sessions, persistent across page reloads
- ⚡ **Groq LLM** — Ultra-fast inference via llama-3.3-70b-versatile

---

## 🚀 Quick Start (Local)

### 1. Install dependencies
```bash
npm install
```

### 2. Set your Groq API Key
Get a free key from https://console.groq.com then either:

Option A — Create `.env` file:
```
GROQ_API_KEY=gsk_your_key_here
PORT=3000
```

Option B — Enter it directly in the app Settings sidebar (saved in browser localStorage)

### 3. Run the server
```bash
npm run dev
```

Open in browser: http://localhost:3000

---

## 📁 Project Structure

```
rag-chatbot-app/
├── server.js          # Express backend (API endpoints)
├── rag.js             # RAG engine (parsing, embedding, search)
├── package.json
├── render.yaml        # One-click Render.com deployment
├── .env.example       # Environment variable template
└── public/
    ├── index.html     # Main frontend UI
    ├── style.css      # Glassmorphic premium styling
    └── app.js         # Full frontend logic
```

---

## 💡 Features

| Feature | Details |
|---|---|
| Document Upload | PDF, TXT, MD — auto-chunked and vector-indexed |
| RAG Search | Local all-MiniLM-L6-v2 embeddings + cosine similarity |
| LLM Chat | Groq API (llama-3.3-70b, llama-3.1-8b, mixtral) |
| Voice Input | Browser SpeechRecognition (Chrome/Edge) |
| Voice Output | Browser SpeechSynthesis TTS with voice selector |
| Image Gen | /image prompt → AI Horde Stable Diffusion (free) |
| Sessions | Multiple chat histories, saved in localStorage |
| Dark Mode | Full glassmorphic dark theme |

---

## 🌐 Deploy to Render (Free)

### Step 1 — Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/aethermind.git
git push -u origin main
```

### Step 2 — Connect to Render
1. Go to render.com → New → Web Service
2. Connect your GitHub repo
3. Render auto-detects render.yaml — click Deploy

### Step 3 — Set environment variables in Render dashboard
```
GROQ_API_KEY = gsk_your_key_here
NODE_ENV     = production
```

### Step 4 — Done!
Render gives you a live URL like: https://rag-chatbot-project-advanced.onrender.com/

Note: On the Render free tier, the server sleeps after 15 minutes of inactivity.
First load after sleep takes ~30 seconds.

---

## 🔑 API Endpoints

| Method | Path | Description |
|---|---|---|
| GET | /api/status | Server + embedding engine status |
| GET | /api/documents | List indexed documents |
| POST | /api/upload | Upload and index a file |
| DELETE | /api/documents/:filename | Delete a document |
| POST | /api/query | RAG chat completion |
| POST | /api/generate-image | AI image generation (AI Horde) |

---

## Image Generation Commands

Type in chat:
```
/image a futuristic city at sunset
/image watercolor painting of a cat
/image portrait of a robot in a library
```

Images are generated via AI Horde (https://aihorde.net) — completely free, no API key required.
Generation takes 30-90 seconds.
