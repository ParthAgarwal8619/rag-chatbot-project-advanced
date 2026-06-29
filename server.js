import express from 'express';
import multer from 'multer';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { 
  initEmbeddings, 
  indexDocument, 
  getDocuments, 
  deleteDocument, 
  retrieveRelevantChunks 
} from './rag.js';

// Setup environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Configure Multer for in-memory uploads (keeps server clean)
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Initialize embedding engine on startup
initEmbeddings();

// --- API Endpoints ---

// Get list of indexed documents
app.get('/api/documents', (req, res) => {
  try {
    const docs = getDocuments();
    res.json(docs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload and index a document
app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }
    const result = await indexDocument(
      req.file.buffer, 
      req.file.originalname, 
      req.file.size
    );
    res.json({ message: 'File uploaded and indexed successfully.', details: result });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Delete an indexed document
app.delete('/api/documents/:filename', (req, res) => {
  try {
    const filename = req.params.filename;
    const success = deleteDocument(filename);
    if (success) {
      res.json({ message: `Successfully deleted document: ${filename}` });
    } else {
      res.status(404).json({ error: `Document not found: ${filename}` });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Check system status (e.g. if embedding model is loaded)
app.get('/api/status', (req, res) => {
  res.json({
    status: 'online',
    embeddingEngine: 'all-MiniLM-L6-v2',
    groqEnvKeyExists: !!process.env.GROQ_API_KEY
  });
});

// Chat completion endpoint (with option for RAG query)
app.post('/api/query', async (req, res) => {
  try {
    const { messages, useRAG, model = 'llama-3.3-70b-versatile' } = req.body;
    
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required.' });
    }

    // Extract API Key from Auth headers or dotenv
    const groqApiKey = req.headers.authorization?.split(' ')[1] || process.env.GROQ_API_KEY;
    if (!groqApiKey || groqApiKey === 'null' || groqApiKey === 'undefined') {
      return res.status(401).json({ 
        error: 'Groq API Key is required. Please set it in settings or the server .env file.' 
      });
    }

    const latestUserMessage = messages[messages.length - 1].content;
    let retrievedChunks = [];
    let systemPrompt = "You are a helpful, intelligent AI Chatbot. Answer the user's questions clearly.";

    if (useRAG) {
      // Fetch relevant document chunks
      retrievedChunks = await retrieveRelevantChunks(latestUserMessage, 4);
      
      if (retrievedChunks.length > 0) {
        const contextText = retrievedChunks
          .map((chunk, idx) => `[Source ${idx + 1}] File: ${chunk.filename}\nContent: ${chunk.text}`)
          .join('\n\n');
        
        systemPrompt = `You are a helpful, advanced RAG AI Assistant.
You have access to a Personal Knowledge Base containing uploaded documents.

If the user's question can be answered using the retrieved documents, use them to provide a precise, context-aware answer.
When you use information from the retrieved documents, you MUST cite the sources by referencing their numbers, like [Source 1], [Source 2], etc.
If the retrieved documents do not contain the answer, answer the question to the best of your general knowledge, but clearly state that the information was not found in the uploaded documents.

Here is the retrieved context from the user's personal documents:
---
${contextText}
---`;
      } else {
        systemPrompt = `You are a helpful RAG AI Assistant. The user has turned on document retrieval, but NO documents have been uploaded yet or no matches were found.
Briefly notify the user that they can upload files (PDF, TXT, MD) in the sidebar to build their personal knowledge assistant, then answer their question to the best of your general knowledge.`;
      }
    }

    // Prepare message array for Groq (clean up custom fields like 'sources' to prevent API validation errors)
    const apiMessages = [
      { role: 'system', content: systemPrompt },
      ...messages.slice(-8).map(m => ({ role: m.role, content: m.content }))
    ];

    console.log(`Sending query to Groq (${model}) with RAG=${useRAG && retrievedChunks.length > 0}`);

    // Call Groq API
    const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${groqApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: apiMessages,
        temperature: 0.7,
        max_tokens: 1024
      })
    });

    if (!groqResponse.ok) {
      const errorData = await groqResponse.json().catch(() => ({}));
      console.error("Groq API Error:", errorData);
      return res.status(groqResponse.status).json({ 
        error: errorData.error?.message || 'Error communicating with Groq API.' 
      });
    }

    const data = await groqResponse.json();
    const answer = data.choices[0].message.content;

    res.json({
      answer,
      sources: retrievedChunks.map(c => ({ filename: c.filename, text: c.text.slice(0, 150) + '...' }))
    });

  } catch (err) {
    console.error("Query API Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// --- AI Image Generation via Pollinations AI (Instant & Free) ---
app.post('/api/generate-image', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt is required.' });

    const seed = Math.floor(Math.random() * 1000000);
    // Use pollinations AI which generates images instantly
    const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=512&seed=${seed}&nologo=true`;

    // Return the URL and the seed
    res.json({ imageUrl, seed, source: 'pollinations' });
  } catch (err) {
    console.error('Image generation error:', err);
    res.status(500).json({ error: err.message });
  }
});

// --- Proxy Image to bypass CORS for downloads ---
app.get('/api/proxy-image', async (req, res) => {
  try {
    const { url } = req.query;
    if (!url) return res.status(400).send('URL is required');

    const imageRes = await fetch(url);
    if (!imageRes.ok) throw new Error(`Failed to fetch image: ${imageRes.statusText}`);

    const buffer = await imageRes.arrayBuffer();
    res.setHeader('Content-Type', imageRes.headers.get('Content-Type') || 'image/jpeg');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Proxy image error:', err);
    res.status(500).send(err.message);
  }
});

// Start Express Server
app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`  RAG Chatbot Server running on http://localhost:${PORT}`);
  console.log(`=======================================================`);
});
