import fs from 'fs';
import path from 'path';
import pdfParse from 'pdf-parse';
import { pipeline } from '@huggingface/transformers';

// Use /tmp on cloud hosts (e.g. Render free tier), fallback to local for dev
const STORE_FILE = process.env.NODE_ENV === 'production'
  ? '/tmp/rag_store.json'
  : './rag_store.json';

let extractor = null;
let useEmbeddings = false;
let store = {
  documents: {}, // filename -> { size, uploadedAt, wordCount }
  chunks: []     // Array of { id, filename, text, index, embedding }
};

// Initialize Embeddings in the background
export async function initEmbeddings() {
  try {
    console.log("Initializing local embedding engine (@huggingface/transformers)...");
    extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
    useEmbeddings = true;
    console.log("Embedding engine successfully loaded! Using Xenova/all-MiniLM-L6-v2.");
  } catch (err) {
    console.warn("Could not load local embedding model (offline or resource limit). Falling back to TF-IDF Search.", err.message);
    useEmbeddings = false;
  }
  loadStore();
}

// Load RAG JSON store from file
export function loadStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const data = fs.readFileSync(STORE_FILE, 'utf-8');
      store = JSON.parse(data);
      console.log(`Loaded RAG store: ${Object.keys(store.documents).length} documents, ${store.chunks.length} chunks.`);
    } else {
      console.log("No existing RAG store found. Initializing empty store.");
      saveStore();
    }
  } catch (err) {
    console.error("Error loading RAG store:", err);
  }
}

// Save RAG JSON store to file
export function saveStore() {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.error("Error saving RAG store:", err);
  }
}

// Extract text from file buffer based on mimetype/extension
export async function extractText(fileBuffer, filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.pdf') {
    const data = await pdfParse(fileBuffer);
    return data.text;
  } else if (ext === '.txt' || ext === '.md') {
    return fileBuffer.toString('utf-8');
  } else {
    throw new Error(`Unsupported file type: ${ext}`);
  }
}

// Simple chunking algorithm with overlap
export function chunkText(text, chunkSize = 800, overlap = 150) {
  const chunks = [];
  const words = text.split(/\s+/);
  let currentChunkWords = [];
  let currentLength = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    currentChunkWords.push(word);
    currentLength += word.length + 1; // plus space

    if (currentLength >= chunkSize) {
      chunks.push(currentChunkWords.join(' '));
      // Calculate overlap: back up by a few words
      const overlapWordsCount = Math.floor(words.length * (overlap / text.length)) || 5;
      const stepBack = Math.max(1, Math.min(currentChunkWords.length - 1, overlapWordsCount));
      i = i - stepBack;
      currentChunkWords = [];
      currentLength = 0;
    }
  }

  // Push remainder
  if (currentChunkWords.length > 0) {
    chunks.push(currentChunkWords.join(' '));
  }

  // Filter out empty or extremely small chunks
  return chunks.filter(c => c.trim().length > 30);
}

// Helper to generate embedding for a single text chunk
async function generateEmbedding(text) {
  if (!useEmbeddings || !extractor) return null;
  try {
    const output = await extractor(text, { 
      pooling: 'mean', 
      normalize: true 
    });
    return output.tolist()[0]; // Extract the vector as standard JS array
  } catch (err) {
    console.error("Error generating embedding:", err);
    return null;
  }
}

// Index a document: Parse -> Chunk -> Embed -> Save
export async function indexDocument(fileBuffer, filename, size) {
  console.log(`Indexing document: ${filename} (${size} bytes)`);
  const text = await extractText(fileBuffer, filename);
  const textChunks = chunkText(text);

  console.log(`Document chunked into ${textChunks.length} segments.`);
  
  // Remove existing chunks of the same file to allow overwrites
  store.chunks = store.chunks.filter(c => c.filename !== filename);

  const newChunks = [];
  for (let i = 0; i < textChunks.length; i++) {
    const chunkText = textChunks[i];
    let embedding = null;
    if (useEmbeddings) {
      console.log(`[${i+1}/${textChunks.length}] Embedding chunk...`);
      embedding = await generateEmbedding(chunkText);
    }
    
    newChunks.push({
      id: `${filename}-${i}`,
      filename,
      text: chunkText,
      index: i,
      embedding
    });
  }

  store.chunks.push(...newChunks);
  store.documents[filename] = {
    size,
    uploadedAt: new Date().toISOString(),
    wordCount: text.split(/\s+/).length,
    chunkCount: textChunks.length
  };

  saveStore();
  return {
    filename,
    chunks: textChunks.length,
    useEmbeddings
  };
}

// Delete document from store
export function deleteDocument(filename) {
  if (!store.documents[filename]) {
    return false;
  }
  delete store.documents[filename];
  store.chunks = store.chunks.filter(c => c.filename !== filename);
  saveStore();
  return true;
}

// List all uploaded documents
export function getDocuments() {
  return store.documents;
}

// Tokenize text for TF-IDF fallback
function tokenize(text) {
  return text.toLowerCase()
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter(t => t.length > 2);
}

// TF-IDF similarity function for fallback
function scoreChunksTfIdf(query, chunks) {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0 || chunks.length === 0) {
    return chunks.map(c => ({ chunk: c, score: 0 }));
  }

  const docCount = chunks.length;
  const df = {};
  queryTokens.forEach(token => {
    let count = 0;
    chunks.forEach(chunk => {
      if (chunk.text.toLowerCase().includes(token)) {
        count++;
      }
    });
    df[token] = count;
  });

  const idf = {};
  queryTokens.forEach(token => {
    idf[token] = Math.log((docCount + 1) / (df[token] + 1)) + 1;
  });

  return chunks.map(chunk => {
    let score = 0;
    const chunkTextLower = chunk.text.toLowerCase();
    const chunkTokens = tokenize(chunk.text);
    
    queryTokens.forEach(token => {
      const occurrences = (chunkTextLower.match(new RegExp(`\\b${token}\\b`, 'g')) || []).length;
      if (occurrences > 0 && chunkTokens.length > 0) {
        const tf = occurrences / chunkTokens.length;
        score += tf * idf[token];
      }
    });

    return { chunk, score };
  });
}

// Cosine similarity between two vectors
function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0.0;
  let normA = 0.0;
  let normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Retrieve top relevant chunks for a query
export async function retrieveRelevantChunks(query, limit = 4) {
  if (store.chunks.length === 0) return [];

  // If using embeddings and model is loaded
  if (useEmbeddings && extractor) {
    console.log("Retrieving via Vector Similarity...");
    const queryEmbedding = await generateEmbedding(query);
    if (queryEmbedding) {
      const scored = store.chunks
        .map(chunk => {
          if (!chunk.embedding) return { chunk, score: 0 };
          const score = cosineSimilarity(queryEmbedding, chunk.embedding);
          return { chunk, score };
        })
        .filter(item => item.score > 0.15) // simple similarity threshold
        .sort((a, b) => b.score - a.score);

      return scored.slice(0, limit).map(item => ({
        ...item.chunk,
        score: item.score,
        method: 'vector'
      }));
    }
  }

  // Fallback to TF-IDF keyword search
  console.log("Retrieving via TF-IDF Keyword Match...");
  const scored = scoreChunksTfIdf(query, store.chunks)
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map(item => ({
    ...item.chunk,
    score: item.score,
    method: 'tfidf'
  }));
}
