const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

const { execFileSync } = require('child_process');
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b'
];

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemma-3-27b-it'
];

const ONEAI_MODELS = [
  'gpt-4o-mini',
  'deepseek-chat',
  'llama-3.3-70b-versatile'
];


const exhaustedMap = new Map();

function isExhausted(key, model) {
  const exp = exhaustedMap.get(`${key}:${model}`);
  if (!exp) return false;
  if (Date.now() > exp) {
    exhaustedMap.delete(`${key}:${model}`);
    return false;
  }
  return true;
}

function markExhausted(key, model, mins = 10) {
  exhaustedMap.set(`${key}:${model}`, Date.now() + mins * 60 * 1000);
}

app.use(express.json({ limit: '25mb' }));
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
if (!fs.existsSync(DB_PATH)) {
  fs.writeFileSync(DB_PATH, JSON.stringify({ workspaces: [], music: [], apiKeys: [] }, null, 2));
}

function readDB() {
  const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  if (!data.workspaces) data.workspaces = [];
  if (!data.music) data.music = [];
  if (!data.apiKeys) data.apiKeys = [];
  return data;
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function getAllApiKeys() {
  const db = readDB();
  const envKeys = `${process.env.GROQ_API_KEY || ''},${process.env.GEMINI_API_KEY || ''}`
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);
  const storedKeys = (db.apiKeys || []).map(k => k.trim()).filter(Boolean);
  const unique = [...new Set([...storedKeys, ...envKeys])];
  return unique;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

function smartTrim(text, maxLen = 6500) {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const head = Math.floor(maxLen * 0.7);
  const tail = maxLen - head;
  return clean.slice(0, head) + '\n...[bagian tengah diringkas]...\n' + clean.slice(-tail);
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractJsonObject(text, marker) {
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  const start = text.indexOf('{', idx);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch (e) {
          return null;
        }
      }
    }
  }
  return null;
}

async function fetchUrlContent(rawUrl) {
  const url = rawUrl.trim();
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8'
  };

  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    const videoId = ytMatch[1];
    let title = `Video YouTube (${videoId})`;
    let author = "";
    let desc = "";
    let tracks = [];

    try {
      const oRes = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, {
        headers,
        signal: AbortSignal.timeout(8000)
      });
      if (oRes.ok) {
        const oData = await oRes.json();
        if (oData && oData.title) title = oData.title;
        if (oData && oData.author_name) author = oData.author_name;
      }
    } catch (_) {}

    try {
      const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
        headers,
        signal: AbortSignal.timeout(15000)
      });
      if (res.ok) {
        const html = await res.text();
        const player = extractJsonObject(html, "ytInitialPlayerResponse");
        if (player?.videoDetails?.title) title = player.videoDetails.title;
        if (player?.videoDetails?.author) author = player.videoDetails.author;
        desc = player?.videoDetails?.shortDescription || "";
        tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      }
    } catch (e) {
      if (!author && title === `Video YouTube (${videoId})`) {
        throw new Error(`Gagal mengakses YouTube (${e && e.message ? e.message : "koneksi terputus/timeout"}).`);
      }
    }

    if (tracks.length > 0) {
      const track = tracks.find(t => t.languageCode === "id")
        || tracks.find(t => t.languageCode && t.languageCode.startsWith("en"))
        || tracks[0];
      try {
        const capRes = await fetch(track.baseUrl, { signal: AbortSignal.timeout(12000) });
        if (capRes.ok) {
          const capXml = await capRes.text();
          const transcript = decodeEntities(capXml.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
          if (transcript.length > 30) {
            return {
              name: `YouTube: ${title}`,
              content: `Judul Video: ${title}${author ? "\nChannel: " + author : ""}\n\nTranskrip Materi:\n${transcript}`
            };
          }
        }
      } catch (_) {}
    }

    if (desc && desc.trim().length > 20) {
      return {
        name: `YouTube (Deskripsi): ${title}`,
        content: `Judul Video: ${title}${author ? "\nChannel: " + author : ""}\n\nDeskripsi Video:\n${desc.trim()}`
      };
    }

    return {
      name: `YouTube (Info): ${title}`,
      content: `Judul Video: ${title}${author ? "\nChannel: " + author : ""}\nLink: https://www.youtube.com/watch?v=${videoId}\n\nCatatan: Video ini tidak menyediakan transkrip otomatis atau deskripsi panjang.`
    };
  }

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Gagal membuka link (Status HTTP ${res.status})`);
  const html = await res.text();

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : url;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(cleaned).replace(/\s+/g, ' ').trim();
  if (text.length < 100) {
    throw new Error('Isi artikel terlalu sedikit atau web memblokir akses otomatis.');
  }

  return {
    name: `Web: ${pageTitle.slice(0, 60)}`,
    content: `Sumber URL: ${url}\nJudul: ${pageTitle}\n\nIsi Materi:\n${text}`
  };
}

function extractFileTextNow(filePath, mimeType) {
  if (!fs.existsSync(filePath)) return '';
  if (mimeType === 'text/plain') {
    return fs.readFileSync(filePath, 'utf8').trim();
  }
  if (mimeType === 'application/pdf') {
    try {
      return execFileSync('pdftotext', [filePath, '-'], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024
      }).trim();
    } catch (e) {
      return '';
    }
  }
  return '';
}

function buildSourceParts(ws, db) {
  const parts = [{ text: 'Materi referensi belajar pengguna:' }];
  const perSourceBudget = Math.max(2500, Math.floor(6500 / Math.max(1, ws.sources.length)));
  let cacheUpdated = false;

  for (const src of ws.sources) {
    if (src.type === 'text') {
      parts.push({ text: `\n--- ${src.name} ---\n${smartTrim(src.content, perSourceBudget)}` });
    } else if (src.type === 'file' && fs.existsSync(src.path)) {
      if (src.mimeType === 'text/plain' || src.mimeType === 'application/pdf') {
        if (typeof src.cachedText !== 'string') {
          src.cachedText = extractFileTextNow(src.path, src.mimeType);
          cacheUpdated = true;
        }
        if (src.cachedText.length > 50) {
          parts.push({ text: `\n--- ${src.name} ---\n${smartTrim(src.cachedText, perSourceBudget)}` });
          continue;
        }
      }
      const b64 = fs.readFileSync(src.path).toString('base64');
      parts.push({ text: `\n--- GAMBAR/SCAN: ${src.name} ---` });
      parts.push({ inlineData: { mimeType: src.mimeType, data: b64 } });
    }
  }

  if (cacheUpdated && db) writeDB(db);
  return parts;
}

async function callGroqSingle(apiKey, model, contents, systemInstruction, maxTokens) {
  const messages = [{ role: 'system', content: systemInstruction }];
  let hasImage = false;

  for (const c of contents) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const contentBlocks = [];
    const textOnly = [];

    for (const p of c.parts || []) {
      if (p.text) {
        textOnly.push(p.text);
        contentBlocks.push({ type: 'text', text: p.text });
      }
      if (p.inlineData) {
        hasImage = true;
        contentBlocks.push({
          type: 'image_url',
          image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
        });
      }
    }

    const msgHasImg = contentBlocks.some(b => b.type === 'image_url');
    if (msgHasImg) {
      messages.push({ role, content: contentBlocks });
    } else if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  const targetModel = hasImage ? 'meta-llama/llama-4-scout-17b-16e-instruct' : model;
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: targetModel,
      messages,
      temperature: 0.35,
      max_tokens: maxTokens
    }),
    signal: AbortSignal.timeout(15000)
  });

  const data = await res.json();
  if (res.ok) {
    return data.choices?.[0]?.message?.content || '';
  }
  const err = new Error(data.error?.message || `Groq HTTP ${res.status}`);
  err.status = res.status;
  throw err;
}

async function callGeminiSingle(apiKey, model, contents, systemInstruction, isJson, maxTokens) {
  const isGemma = model.startsWith('gemma-');
  const finalContents = JSON.parse(JSON.stringify(contents));

  if (isGemma && systemInstruction && finalContents.length > 0) {
    const firstUser = finalContents.find(c => c.role === 'user') || finalContents[0];
    firstUser.parts.unshift({ text: `[Instruksi Sistem: ${systemInstruction}]\n\n` });
  }

  const body = {
    contents: finalContents,
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: maxTokens
    }
  };

  if (!isGemma) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
    if (isJson) {
      body.generationConfig.responseMimeType = 'application/json';
    }
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(16000)
    }
  );

  const data = await res.json();
  if (res.ok) {
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  const err = new Error(data.error?.message || `Gemini HTTP ${res.status}`);
  err.status = res.status;
  throw err;
}

async function callOneAISingle(apiKey, model, contents, systemInstruction, maxTokens) {
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const c of contents) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const textOnly = (c.parts || []).map(p => p.text).filter(Boolean);
    if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  const endpoints = [
    'https://api.onionring.ai/gateway/chat/completions',
    'https://api.onionring.ai/gateway/v1/chat/completions'
  ];

  let lastErr = null;
  for (const url of endpoints) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.35,
        max_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return data.choices?.[0]?.message?.content || data.output_text || '';
    }
    const err = new Error(data.error?.message || data.message || `OneAI HTTP ${res.status}`);
    err.status = res.status;
    lastErr = err;
    if (res.status !== 404) throw err;
  }
  throw lastErr || new Error('OneAI endpoint tidak ditemukan');
}

async function callOneAISingle(apiKey, model, contents, systemInstruction, maxTokens) {
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const c of contents) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const textOnly = (c.parts || []).map(p => p.text).filter(Boolean);
    if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  const endpoints = [
    'https://api.onionring.ai/gateway/chat/completions',
    'https://api.onionring.ai/gateway/v1/chat/completions'
  ];

  let lastErr = null;
  for (const url of endpoints) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.35,
        max_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return data.choices?.[0]?.message?.content || data.output_text || '';
    }
    const err = new Error(data.error?.message || data.message || `OneAI HTTP ${res.status}`);
    err.status = res.status;
    lastErr = err;
    if (res.status !== 404) throw err;
  }
  throw lastErr || new Error('OneAI endpoint tidak ditemukan');
}

async function callAI(contents, systemInstruction, isJson = false, maxTokens = 1600) {
  const keys = getAllApiKeys();
  if (keys.length === 0) {
    throw new Error('Belum ada API Key! Buka tombol ⚙️ Pengaturan di pojok kanan atas lalu tempel Groq API Key (gsk_...).');
  }

  let lastErr = null;
  let attemptedAny = false;

  for (let kIdx = 0; kIdx < keys.length; kIdx++) {
    const apiKey = keys[kIdx];
    const isOneAI = apiKey.startsWith('gk_');
    const isGroq = apiKey.startsWith('gsk_');
    const providerLabel = isOneAI ? 'OneAI' : (isGroq ? 'Groq' : 'Gemini');
    const modelList = isOneAI ? ONEAI_MODELS : (isGroq ? GROQ_MODELS : GEMINI_MODELS);

    for (const model of modelList) {
      if (isExhausted(apiKey, model)) continue;
      attemptedAny = true;

      const t0 = Date.now();
      try {
        console.log(`[AI] Memakai ${providerLabel} (${model})...`);
        const text = isOneAI
          ? await callOneAISingle(apiKey, model, contents, systemInstruction, maxTokens)
          : (isGroq
            ? await callGroqSingle(apiKey, model, contents, systemInstruction, maxTokens)
            : await callGeminiSingle(apiKey, model, contents, systemInstruction, isJson, maxTokens));

        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`[AI] Sukses pakai ${model} dalam ${sec}s!`);
        return text;
      } catch (err) {
        lastErr = err;
        const msg = (err.message || '').toLowerCase();
        const status = err.status || 0;
        console.log(`[AI] Error ${model} (${status}): ${err.message}`);

        if (status === 429 || msg.includes('quota') || msg.includes('rate limit')) {
          markExhausted(apiKey, model, 10);
          continue;
        }

        if (status === 404 || msg.includes('not found') || msg.includes('no longer available')) {
          markExhausted(apiKey, model, 1440);
          continue;
        }

        if (status === 401 || msg.includes('invalid api key') || msg.includes('api key not valid')) {
          break;
        }

        if (status === 503 || status === 500 || err.name === 'TimeoutError' || err.name === 'AbortError' || msg.includes('fetch')) {
          continue;
        }

        throw err;
      }
    }
  }

  if (!attemptedAny) {
    throw new Error('Semua kuota model sedang penuh sementara. Coba lagi sebentar atau tambah API Key baru di Pengaturan.');
  }
  throw lastErr || new Error('Gagal memproses permintaan AI');
}

function parseSafeJSON(raw) {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket !== -1) {
    return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
  }
  const parsed = JSON.parse(cleaned);
  if (Array.isArray(parsed)) return parsed;
  const arr = Object.values(parsed).find(v => Array.isArray(v));
  if (arr) return arr;
  throw new Error('Format soal JSON tidak valid');
}

function parseSafeJSONObject(raw) {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first !== -1 && last !== -1) {
    return JSON.parse(cleaned.slice(first, last + 1));
  }
  return JSON.parse(cleaned);
}

// --- API KEYS MANAGEMENT ---
app.get('/api/keys', (req, res) => {
  const keys = getAllApiKeys();
  const db = readDB();
  const storedSet = new Set(db.apiKeys || []);

  res.json(keys.map(k => ({
    masked: k.length > 10 ? `${k.slice(0, 6)}...${k.slice(-4)}` : '***',
    raw: k,
    provider: k.startsWith('gsk_') ? '⚡ Groq (Aktif)' : 'Google Gemini',
    removable: storedSet.has(k)
  })));
});

app.post('/api/keys', (req, res) => {
  const key = (req.body.key || '').trim();
  if (key.length < 15) return res.status(400).json({ error: 'Format API Key tidak valid!' });
  const db = readDB();
  if (!db.apiKeys.includes(key)) {
    db.apiKeys.unshift(key);
    writeDB(db);
  }
  exhaustedMap.clear();
  res.json({ ok: true });
});

app.delete('/api/keys', (req, res) => {
  const key = (req.body.key || '').trim();
  const db = readDB();
  db.apiKeys = (db.apiKeys || []).filter(k => k !== key);
  writeDB(db);
  exhaustedMap.clear();
  res.json({ ok: true });
});

// --- API WORKSPACES ---
app.get('/api/workspaces', (req, res) => {
  const db = readDB();
  const list = db.workspaces.map(w => ({
    id: w.id,
    title: w.title,
    sourceCount: w.sources.length
  }));
  res.json(list);
});

app.post('/api/workspaces', (req, res) => {
  const db = readDB();
  const newWs = {
    id: 'ws_' + Date.now(),
    title: req.body.title || 'Topik Baru',
    sources: [],
    summary: '',
    chat: [],
    quiz: [],
    flashcards: []
  };
  db.workspaces.push(newWs);
  writeDB(db);
  res.json(newWs);
});

app.get('/api/workspaces/:id', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  res.json(ws);
});

app.delete('/api/workspaces/:id', (req, res) => {
  const db = readDB();
  const idx = db.workspaces.findIndex(w => w.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  for (const src of db.workspaces[idx].sources) {
    if (src.type === 'file' && fs.existsSync(src.path)) {
      fs.unlinkSync(src.path);
    }
  }
  db.workspaces.splice(idx, 1);
  writeDB(db);
  res.json({ ok: true });
});

app.post('/api/workspaces/:id/sources', upload.single('file'), (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  if (req.file) {
    const cachedText = extractFileTextNow(req.file.path, req.file.mimetype);
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: req.file.originalname,
      type: 'file',
      path: req.file.path,
      mimeType: req.file.mimetype,
      cachedText
    });
  } else if (req.body.text) {
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: req.body.name || 'Catatan Teks',
      type: 'text',
      content: req.body.text
    });
  } else {
    return res.status(400).json({ error: 'File atau teks kosong' });
  }

  writeDB(db);
  res.json(ws.sources);
});

app.post('/api/workspaces/:id/import-url', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

    const { url } = req.body;
    if (!url || !url.startsWith('http')) {
      return res.status(400).json({ error: 'Masukkan link URL yang valid (diawali http:// atau https://)' });
    }

    const extracted = await fetchUrlContent(url);
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: extracted.name,
      type: 'text',
      content: extracted.content
    });

    writeDB(db);
    res.json({ sources: ws.sources, importedName: extracted.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/workspaces/:id/sources/:srcId', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  const idx = ws.sources.findIndex(s => s.id === req.params.srcId);
  if (idx !== -1) {
    const src = ws.sources[idx];
    if (src.type === 'file' && fs.existsSync(src.path)) fs.unlinkSync(src.path);
    ws.sources.splice(idx, 1);
    writeDB(db);
  }
  res.json(ws.sources);
});

app.post('/api/workspaces/:id/summarize', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload minimal 1 materi atau catatan dulu!' });
    }

    const parts = buildSourceParts(ws, db);
    parts.push({
      text: 'Buat rangkuman padat dalam bahasa Indonesia, terstruktur, langsung ke inti materi (poin utama, definisi, rumus penting, dan kesimpulan). Hindari basa-basi.'
    });

    const summary = await callAI(
      [{ role: 'user', parts }],
      'Kamu adalah Volt AI, asisten belajar bahasa Indonesia yang ringkas, tajam, dan bernuansa teknis. Tulis rangkuman padat yang cepat dibaca.',
      false,
      1800
    );

    ws.summary = summary;
    writeDB(db);
    res.json({ summary });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/workspaces/:id/chat', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

    const { message, imageBase64, imageMime } = req.body;
    const contents = [];

    if (ws.sources.length > 0) {
      contents.push({ role: 'user', parts: buildSourceParts(ws, db) });
      contents.push({ role: 'model', parts: [{ text: 'Siap, materi sudah dipahami.' }] });
    }

    for (const msg of ws.chat.slice(-6)) {
      contents.push({ role: msg.role, parts: [{ text: smartTrim(msg.text, 1200) }] });
    }

    const userParts = [{ text: message || 'Jelaskan dan selesaikan soal pada gambar ini secara ringkas dan jelas dalam bahasa Indonesia.' }];
    if (imageBase64 && imageMime) {
      userParts.push({ inlineData: { mimeType: imageMime, data: imageBase64 } });
    }
    contents.push({ role: 'user', parts: userParts });

    const reply = await callAI(
      contents,
      'Kamu adalah Volt AI, tutor belajar pribadi berbahasa Indonesia yang jelas, langsung ke inti, dan mudah dipahami.',
      false,
      1500
    );

    ws.chat.push({ role: 'user', text: imageBase64 ? `[Foto Soal] ${message}` : message });
    ws.chat.push({ role: 'model', text: reply });
    writeDB(db);

    res.json({ reply, chat: ws.chat });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/workspaces/:id/mindmap', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  ws.mindmap = '';
  writeDB(db);
  res.json({ ok: true, workspace: ws });
});

app.delete('/api/workspaces/:id/summary', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  ws.summary = '';
  writeDB(db);
  res.json({ ok: true, workspace: ws });
});

app.delete('/api/workspaces/:id/chat', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (ws) {
    ws.chat = [];
    writeDB(db);
  }
  res.json({ ok: true });
});

// --- API MODE PENGUJI LISAN ---
app.post('/api/workspaces/:id/oral', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum memulai ujian lisan!' });
    }

    const { action, question, userAnswer, history } = req.body;
    const parts = buildSourceParts(ws, db);

    if (action === 'start') {
      parts.push({
        text: `Kamu adalah dosen penguji ujian lisan (responsi) yang ramah namun tajam.
Berikan sapaan pembuka singkat (1 kalimat) dan 1 pertanyaan lisan inti yang menguji pemahaman konsep dari materi di atas. Gunakan bahasa lisan natural tanpa simbol markdown.
Kembalikan HANYA JSON object valid:
{"greeting":"Sapaan singkat","nextQuestion":"Pertanyaan lisan pertama..."}`
      });

      const raw = await callAI(
        [{ role: 'user', parts }],
        'Dosen penguji lisan bahasa Indonesia. Output strictly valid JSON object only.',
        true,
        700
      );

      const parsed = parseSafeJSONObject(raw);
      return res.json({
        greeting: parsed.greeting || 'Oke, kita mulai simulasi ujian lisannya.',
        nextQuestion: parsed.nextQuestion
      });
    }

    const prevQuestions = (history || []).map((h, i) => `${i + 1}. ${h.question}`).join('\n');
    parts.push({
      text: `Kamu sedang menguji mahasiswa secara lisan berdasarkan materi di atas.
Pertanyaan sebelumnya yang sudah ditanyakan:
${prevQuestions || '-'}

Pertanyaan saat ini: "${question}"
Jawaban mahasiswa: "${userAnswer}"

Tugasmu:
1. Nilai ketepatan jawaban mahasiswa (0 sampai 100).
2. Berikan evaluasi lisan singkat (2-3 kalimat natural tanpa simbol markdown: jelaskan bagian yang sudah benar dan koreksi/lengkapi konsep yang kurang tepat).
3. Ajukan 1 pertanyaan lisan baru dari bagian lain materi yang belum ditanyakan.

Kembalikan HANYA JSON object valid:
{"score":85,"feedback":"Evaluasi singkat...","nextQuestion":"Pertanyaan berikutnya..."}`
    });

    const raw = await callAI(
      [{ role: 'user', parts }],
      'Dosen penguji lisan bahasa Indonesia. Output strictly valid JSON object only.',
      true,
      900
    );

    const parsed = parseSafeJSONObject(raw);
    return res.json({
      score: typeof parsed.score === 'number' ? parsed.score : 75,
      feedback: parsed.feedback || 'Jawaban cukup baik.',
      nextQuestion: parsed.nextQuestion
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/workspaces/:id/quiz', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum membuat kuis!' });
    }

    const count = req.body.count || 5;
    const parts = buildSourceParts(ws, db);
    parts.push({
      text: `Buat ${count} soal pilihan ganda bahasa Indonesia singkat & tajam dari materi di atas. Pertanyaan maksimal 2 kalimat, opsi singkat, pembahasan maksimal 1 kalimat.
Kembalikan HANYA JSON array valid tanpa teks pembuka/penutup:
[{"question":"...","options":["A","B","C","D"],"answerIndex":0,"explanation":"..."}]`
    });

    const raw = await callAI(
      [{ role: 'user', parts }],
      'Pembuat soal ujian berbahasa Indonesia yang cepat dan akurat. Output strictly valid JSON array only.',
      true,
      1400
    );

    const quiz = parseSafeJSON(raw);
    ws.quiz = quiz;
    writeDB(db);
    res.json({ quiz });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/workspaces/:id/flashcards', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum membuat flashcards!' });
    }

    const parts = buildSourceParts(ws, db);
    parts.push({
      text: `Buat 7 flashcard konsep/rumus/istilah inti bahasa Indonesia dari materi di atas. Singkat dan padat.
Kembalikan HANYA JSON array valid tanpa teks pembuka/penutup:
[{"front":"Istilah/Pertanyaan","back":"Jawaban singkat 1-2 kalimat"}]`
    });

    const raw = await callAI(
      [{ role: 'user', parts }],
      'Spesialis flashcard berbahasa Indonesia. Output strictly valid JSON array only.',
      true,
      1200
    );

    const flashcards = parseSafeJSON(raw);
    ws.flashcards = flashcards;
    writeDB(db);
    res.json({ flashcards });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- API MUSIK PERMANEN ---
app.get('/api/music', (req, res) => {
  const db = readDB();
  res.json(db.music || []);
});

app.post('/api/music', upload.array('files', 20), (req, res) => {
  const db = readDB();
  if (!db.music) db.music = [];

  if (req.files && req.files.length > 0) {
    for (const f of req.files) {
      const cleanName = f.originalname.replace(/\.[^/.]+$/, '');
      db.music.push({
        id: 'mus_' + Date.now() + '_' + Math.round(Math.random() * 1000),
        title: '🎵 ' + cleanName,
        type: 'file',
        url: '/uploads/' + f.filename,
        filePath: f.path
      });
    }
  } else if (req.body.videoId) {
    db.music.push({
      id: 'mus_' + Date.now(),
      title: req.body.title || '▶️ Lagu YouTube (' + req.body.videoId + ')',
      type: 'youtube',
      videoId: req.body.videoId
    });
  }
  writeDB(db);
  res.json(db.music);
});

app.delete('/api/music/:id', (req, res) => {
  const db = readDB();
  if (!db.music) db.music = [];
  const idx = db.music.findIndex(m => m.id === req.params.id);
  if (idx !== -1) {
    const item = db.music[idx];
    if (item.type === 'file' && item.filePath && fs.existsSync(item.filePath)) {
      fs.unlinkSync(item.filePath);
    }
    db.music.splice(idx, 1);
    writeDB(db);
  }
  res.json(db.music);
});


/* ELVORA-MEDIA-DL-START */
{
  const { execFileSync: elvExecFileSync } = require("child_process");
  const elvCrypto = require("crypto");

  const MEDIA_TMP_DIR = path.join(__dirname, "downloads_tmp");
  if (!fs.existsSync(MEDIA_TMP_DIR)) {
    fs.mkdirSync(MEDIA_TMP_DIR, { recursive: true });
  }

  function hasFfmpegInstalled() {
    try {
      elvExecFileSync("ffmpeg", ["-version"], { stdio: "ignore", timeout: 5000 });
      return true;
    } catch (_) {
      return false;
    }
  }

  function isAllowedMediaUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || "").trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === "youtube.com" ||
        host.endsWith(".youtube.com") ||
        host === "youtu.be" ||
        host === "tiktok.com" ||
        host.endsWith(".tiktok.com") ||
        host.endsWith(".tiktokv.com")
      );
    } catch (_) {
      return false;
    }
  }

  function cleanupOldMediaFiles() {
    try {
      const now = Date.now();
      const maxAgeMs = 60 * 60 * 1000;
      const files = fs.readdirSync(MEDIA_TMP_DIR);
      for (const f of files) {
        const full = path.join(MEDIA_TMP_DIR, f);
        const st = fs.statSync(full);
        if (st.isFile() && now - st.mtimeMs > maxAgeMs) {
          fs.unlinkSync(full);
        }
      }
    } catch (_) {}
  }

  app.post("/api/media-download", (req, res) => {
    cleanupOldMediaFiles();
    const url = String((req.body && req.body.url) || "").trim();
    const format = (req.body && req.body.format) === "mp3" ? "mp3" : "mp4";

    if (!isAllowedMediaUrl(url)) {
      return res.status(400).json({
        ok: false,
        error: "Masukkan link YouTube atau TikTok yang valid (http/https)."
      });
    }

    const jobId = "elv_" + Date.now() + "_" + elvCrypto.randomBytes(3).toString("hex");
    const outTemplate = path.join(MEDIA_TMP_DIR, jobId + ".%(ext)s");
    const ffmpegAvailable = hasFfmpegInstalled();

    const args = ["--no-playlist", "--no-warnings", "-o", outTemplate];
    if (format === "mp3") {
      if (ffmpegAvailable) {
        args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
      } else {
        args.push("-f", "bestaudio/best");
      }
    } else {
      if (ffmpegAvailable) {
        args.push("-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best", "--merge-output-format", "mp4");
      } else {
        args.push("-f", "best[ext=mp4]/best");
      }
    }
    args.push(url);

    try {
      elvExecFileSync("yt-dlp", args, {
        timeout: 180000,
        maxBuffer: 10 * 1024 * 1024
      });

      const matches = fs
        .readdirSync(MEDIA_TMP_DIR)
        .filter((f) => f.startsWith(jobId + ".") && !f.endsWith(".part") && !f.endsWith(".ytdl"));

      if (!matches.length) {
        return res.status(500).json({
          ok: false,
          error: "Proses selesai tetapi file keluaran tidak ditemukan."
        });
      }

      const fileName = matches[0];
      return res.json({
        ok: true,
        fileName,
        format,
        ffmpegAvailable,
        downloadUrl: "/api/media-files/" + encodeURIComponent(fileName)
      });
    } catch (err) {
      const stderrText = err && err.stderr ? String(err.stderr).slice(-500) : "";
      return res.status(500).json({
        ok: false,
        error: "Gagal memproses link media." + (stderrText ? " Detail: " + stderrText.trim() : "")
      });
    }
  });

  app.get("/api/media-files/:name", (req, res) => {
    const safeName = path.basename(String(req.params.name || ""));
    if (!/^elv_[a-zA-Z0-9_.-]+$/.test(safeName)) {
      return res.status(400).send("Nama file tidak valid");
    }
    const fullPath = path.join(MEDIA_TMP_DIR, safeName);
    if (!fullPath.startsWith(MEDIA_TMP_DIR + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).send("File tidak ditemukan");
    }
    res.download(fullPath, safeName);
  });

  app.delete("/api/media-files/:name", (req, res) => {
    const safeName = path.basename(String(req.params.name || ""));
    if (!/^elv_[a-zA-Z0-9_.-]+$/.test(safeName)) {
      return res.status(400).json({ ok: false, error: "Nama file tidak valid." });
    }
    const fullPath = path.join(MEDIA_TMP_DIR, safeName);
    if (!fullPath.startsWith(MEDIA_TMP_DIR + path.sep)) {
      return res.status(400).json({ ok: false, error: "Path file tidak valid." });
    }
    try {
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      return res.json({ ok: true, deleted: safeName });
    } catch (err) {
      return res.status(500).json({ ok: false, error: "Gagal menghapus file di server." });
    }
  });
}
/* ELVORA-MEDIA-DL-END */

/* ELVORA-FILE-CONVERTER-START */
const NL = "\n";
const zlib = require("zlib");
const convCrypto = require("crypto");
const { execFileSync: convExecFileSync } = require("child_process");
const CONV_TMP_DIR = path.join(__dirname, "converted_tmp");
if (!fs.existsSync(CONV_TMP_DIR)) fs.mkdirSync(CONV_TMP_DIR, { recursive: true });
const convUpload = multer({ dest: CONV_TMP_DIR, limits: { fileSize: 40 * 1024 * 1024, files: 20 } });
function cleanupConvFiles(files) {
  for (const f of (files || [])) {
    try { if (f && f.path && fs.existsSync(f.path)) fs.unlinkSync(f.path); } catch (_) {}
  }
}
function getJpegDimensions(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
      const h = buf.readUInt16BE(i + 5);
      const w = buf.readUInt16BE(i + 7);
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    i += 2 + len;
  }
  return { width: 800, height: 1100 };
}
function parsePngForPdf(buf) {
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error("Format PNG harus 8-bit RGB/RGBA. Gunakan JPG atau PNG standar.");
  }
  const idatChunks = [];
  let pos = 8;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.slice(pos + 4, pos + 8).toString("ascii");
    if (type === "IDAT") idatChunks.push(buf.slice(pos + 8, pos + 8 + len));
    if (type === "IEND") break;
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const unfilt = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const fType = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[rowStart + x];
      const a = x >= bpp ? unfilt[outStart + x - bpp] : 0;
      const b = y > 0 ? unfilt[outStart - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? unfilt[outStart - stride + x - bpp] : 0;
      let val = cur;
      if (fType === 1) val = (cur + a) & 0xFF;
      else if (fType === 2) val = (cur + b) & 0xFF;
      else if (fType === 3) val = (cur + ((a + b) >> 1)) & 0xFF;
      else if (fType === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        val = (cur + pr) & 0xFF;
      }
      unfilt[outStart + x] = val;
    }
  }
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0, j = 0; i < unfilt.length; i += bpp, j += 3) {
    rgb[j] = unfilt[i];
    rgb[j + 1] = unfilt[i + 1];
    rgb[j + 2] = unfilt[i + 2];
  }
  return { width: w, height: h, data: zlib.deflateSync(rgb), filter: "/FlateDecode" };
}
function buildImagesToPdf(imgBuffers) {
  const pageW = 595.28, pageH = 841.89, margin = 24;
  const maxW = pageW - margin * 2, maxH = pageH - margin * 2;
  const objects = [];
  const addObj = (b) => { objects.push(b); return objects.length; };
  const catalogId = addObj("");
  const pagesId = addObj("");
  const pageIds = [];
  for (const rawBuf of imgBuffers) {
    const isJpg = rawBuf.length > 3 && rawBuf[0] === 0xFF && rawBuf[1] === 0xD8;
    const isPng = rawBuf.length > 8 && rawBuf[0] === 0x89 && rawBuf[1] === 0x50 && rawBuf[2] === 0x4E && rawBuf[3] === 0x47;
    if (!isJpg && !isPng) throw new Error("File harus berupa gambar JPG/JPEG atau PNG.");
    let dim, streamData, filterName;
    if (isJpg) {
      dim = getJpegDimensions(rawBuf);
      streamData = rawBuf;
      filterName = "/DCTDecode";
    } else {
      const parsed = parsePngForPdf(rawBuf);
      dim = { width: parsed.width, height: parsed.height };
      streamData = parsed.data;
      filterName = parsed.filter;
    }
    const scale = Math.min(maxW / dim.width, maxH / dim.height, 1);
    const drawW = (dim.width * scale).toFixed(2);
    const drawH = (dim.height * scale).toFixed(2);
    const posX = ((pageW - parseFloat(drawW)) / 2).toFixed(2);
    const posY = ((pageH - parseFloat(drawH)) / 2).toFixed(2);
    const imgId = addObj(null);
    const contentStream = "q " + drawW + " 0 0 " + drawH + " " + posX + " " + posY + " cm /Im0 Do Q" + NL;
    const contentId = addObj(null);
    const pageId = addObj(null);
    pageIds.push(pageId);
    const imgHdr = Buffer.from(imgId + " 0 obj" + NL + "<< /Type /XObject /Subtype /Image /Width " + dim.width + " /Height " + dim.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter " + filterName + " /Length " + streamData.length + " >>" + NL + "stream" + NL, "latin1");
    const imgFtr = Buffer.from(NL + "endstream" + NL + "endobj" + NL, "latin1");
    objects[imgId - 1] = Buffer.concat([imgHdr, streamData, imgFtr]);
    objects[contentId - 1] = Buffer.from(contentId + " 0 obj" + NL + "<< /Length " + Buffer.byteLength(contentStream, "latin1") + " >>" + NL + "stream" + NL + contentStream + "endstream" + NL + "endobj" + NL, "latin1");
    objects[pageId - 1] = Buffer.from(pageId + " 0 obj" + NL + "<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + pageW + " " + pageH + "] /Resources << /XObject << /Im0 " + imgId + " 0 R >> >> /Contents " + contentId + " 0 R >>" + NL + "endobj" + NL, "latin1");
  }
  objects[pagesId - 1] = Buffer.from(pagesId + " 0 obj" + NL + "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>" + NL + "endobj" + NL, "latin1");
  objects[catalogId - 1] = Buffer.from(catalogId + " 0 obj" + NL + "<< /Type /Catalog /Pages " + pagesId + " 0 R >>" + NL + "endobj" + NL, "latin1");
  let pdf = Buffer.from("%PDF-1.4" + NL, "latin1");
  const offsets = [0];
  for (const objBuf of objects) { offsets.push(pdf.length); pdf = Buffer.concat([pdf, objBuf]); }
  const xrefPos = pdf.length;
  let xref = "xref" + NL + "0 " + (objects.length + 1) + NL + "0000000000 65535 f " + NL;
  for (let i = 1; i <= objects.length; i++) xref += String(offsets[i]).padStart(10, "0") + " 00000 n " + NL;
  const trailer = "trailer" + NL + "<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>" + NL + "startxref" + NL + xrefPos + NL + "%%EOF" + NL;
  return Buffer.concat([pdf, Buffer.from(xref + trailer, "latin1")]);
}
function escapePdfText(s) {
  return String(s || "").replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function buildTextToPdf(rawText) {
  const lines = String(rawText || "").replace(/\r\n/g, NL).split(NL);
  const wrapped = [];
  for (const line of lines) {
    const clean = line.trimEnd();
    if (!clean) { wrapped.push(""); continue; }
    for (let i = 0; i < clean.length; i += 82) wrapped.push(clean.slice(i, i + 82));
  }
  const pages = [];
  for (let i = 0; i < Math.max(1, wrapped.length); i += 44) pages.push(wrapped.slice(i, i + 44));
  const objects = [];
  const addObj = (b) => { objects.push(Buffer.from(b, "latin1")); return objects.length; };
  const catalogId = addObj("");
  const pagesId = addObj("");
  const fontId = addObj("3 0 obj" + NL + "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>" + NL + "endobj" + NL);
  const pageIds = [];
  for (const pLines of pages) {
    let ops = "BT" + NL + "/F1 11 Tf" + NL + "48 790 Td" + NL + "15 TL" + NL;
    pLines.forEach((ln, idx) => { ops += (idx === 0 ? "" : "T* ") + "(" + escapePdfText(ln) + ") Tj" + NL; });
    ops += "ET" + NL;
    const cId = addObj((objects.length + 1) + " 0 obj" + NL + "<< /Length " + Buffer.byteLength(ops, "latin1") + " >>" + NL + "stream" + NL + ops + "endstream" + NL + "endobj" + NL);
    const pId = addObj((objects.length + 1) + " 0 obj" + NL + "<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 " + fontId + " 0 R >> >> /Contents " + cId + " 0 R >>" + NL + "endobj" + NL);
    pageIds.push(pId);
  }
  objects[pagesId - 1] = Buffer.from(pagesId + " 0 obj" + NL + "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>" + NL + "endobj" + NL, "latin1");
  objects[catalogId - 1] = Buffer.from(catalogId + " 0 obj" + NL + "<< /Type /Catalog /Pages " + pagesId + " 0 R >>" + NL + "endobj" + NL, "latin1");
  let pdf = Buffer.from("%PDF-1.4" + NL, "latin1");
  const offsets = [0];
  for (const b of objects) { offsets.push(pdf.length); pdf = Buffer.concat([pdf, b]); }
  const xrefPos = pdf.length;
  let xref = "xref" + NL + "0 " + (objects.length + 1) + NL + "0000000000 65535 f " + NL;
  for (let i = 1; i <= objects.length; i++) xref += String(offsets[i]).padStart(10, "0") + " 00000 n " + NL;
  const trailer = "trailer" + NL + "<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>" + NL + "startxref" + NL + xrefPos + NL + "%%EOF" + NL;
  return Buffer.concat([pdf, Buffer.from(xref + trailer, "latin1")]);
}
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32Buf(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function buildZipBuffer(entries) {
  const localParts = [], centralParts = []; let offset = 0;
  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, "utf8"), dataBuf = item.data, crc = crc32Buf(dataBuf);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt32LE(crc, 14); loc.writeUInt32LE(dataBuf.length, 18); loc.writeUInt32LE(dataBuf.length, 22); loc.writeUInt16LE(nameBuf.length, 26);
    localParts.push(loc, nameBuf, dataBuf);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(dataBuf.length, 20); cen.writeUInt32LE(dataBuf.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    centralParts.push(cen, nameBuf);
    offset += loc.length + nameBuf.length + dataBuf.length;
  }
  const centralBuf = Buffer.concat(centralParts), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(centralBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}
function parseSimpleCsv(csvText) {
  const rows = []; let row = [], cell = "", inQuotes = false;
  const str = String(csvText || "").replace(/\r\n/g, NL);
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuotes) { if (ch === "\"" && str[i + 1] === "\"") { cell += "\""; i++; } else if (ch === "\"") { inQuotes = false; } else { cell += ch; } }
    else { if (ch === "\"") { inQuotes = true; } else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === NL) { row.push(cell); rows.push(row); row = []; cell = ""; } else { cell += ch; } }
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((c) => String(c).trim() !== ""));
  if (!nonEmpty.length) return [];
  const headers = nonEmpty[0].map((h, idx) => String(h || "col_" + (idx + 1)).trim());
  return nonEmpty.slice(1).map((r) => { const obj = {}; headers.forEach((h, idx) => { obj[h] = r[idx] !== undefined ? r[idx] : ""; }); return obj; });
}
function jsonToCsv(jsonText) {
  const parsed = JSON.parse(String(jsonText || "[]"));
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  if (!arr.length) return "";
  const keys = Array.from(new Set(arr.flatMap((x) => (x && typeof x === "object" ? Object.keys(x) : ["value"]))));
  const esc = (v) => { const str = v === null || v === undefined ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v)); return /[",\n]/.test(str) ? "\"" + str.replace(/"/g, "\"\"") + "\"" : str; };
  return [keys.map(esc).join(","), ...arr.map((item) => keys.map((k) => esc(item && typeof item === "object" ? item[k] : item)).join(","))].join(NL);
}
function cleanupOldConvertedFiles() {
  try {
    const now = Date.now();
    const maxAgeMs = 60 * 60 * 1000;
    for (const f of fs.readdirSync(CONV_TMP_DIR)) {
      const full = path.join(CONV_TMP_DIR, f);
      const st = fs.statSync(full);
      if (st.isFile() && now - st.mtimeMs > maxAgeMs) fs.unlinkSync(full);
    }
  } catch (_) {}
}
app.post("/api/file-convert", convUpload.array("files", 20), (req, res) => {
  cleanupOldConvertedFiles();
  const uploaded = req.files || [];
  const mode = String((req.body && req.body.mode) || "jpg-to-pdf").trim();
  const textInput = String((req.body && req.body.textInput) || "");
  try {
    if (!uploaded.length && !textInput.trim()) return res.status(400).json({ ok: false, error: "Pilih file atau masukkan teks terlebih dahulu." });
    const jobId = "conv_" + Date.now() + "_" + convCrypto.randomBytes(3).toString("hex");
    let outName = "", outBuf = null;
    if (mode === "jpg-to-pdf") {
      if (!uploaded.length) return res.status(400).json({ ok: false, error: "Upload minimal 1 file JPG/JPEG/PNG." });
      outBuf = buildImagesToPdf(uploaded.map((f) => fs.readFileSync(f.path)));
      outName = jobId + ".pdf";
    } else if (mode === "pdf-to-jpg") {
      const pdfFile = uploaded[0];
      if (!pdfFile) return res.status(400).json({ ok: false, error: "Upload file PDF terlebih dahulu." });
      const prefix = path.join(CONV_TMP_DIR, jobId + "_page");
      convExecFileSync("pdftoppm", ["-jpeg", "-r", "150", pdfFile.path, prefix], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
      const pages = fs.readdirSync(CONV_TMP_DIR).filter((f) => f.startsWith(jobId + "_page") && f.endsWith(".jpg")).sort();
      if (!pages.length) return res.status(500).json({ ok: false, error: "Gagal merender halaman PDF ke JPG." });
      const entries = pages.map((pName, idx) => { const pBuf = fs.readFileSync(path.join(CONV_TMP_DIR, pName)); try { fs.unlinkSync(path.join(CONV_TMP_DIR, pName)); } catch (_) {} return { name: "halaman_" + (idx + 1) + ".jpg", data: pBuf }; });
      outBuf = buildZipBuffer(entries);
      outName = jobId + "_pages.zip";
    } else if (mode === "txt-to-pdf") {
      const content = uploaded[0] ? fs.readFileSync(uploaded[0].path, "utf8") : textInput;
      outBuf = buildTextToPdf(content);
      outName = jobId + ".pdf";
    } else if (mode === "json-to-csv") {
      const content = uploaded[0] ? fs.readFileSync(uploaded[0].path, "utf8") : textInput;
      outBuf = Buffer.from(jsonToCsv(content), "utf8");
      outName = jobId + ".csv";
    } else if (mode === "csv-to-json") {
      const content = uploaded[0] ? fs.readFileSync(uploaded[0].path, "utf8") : textInput;
      outBuf = Buffer.from(JSON.stringify(parseSimpleCsv(content), null, 2), "utf8");
      outName = jobId + ".json";
    } else {
      return res.status(400).json({ ok: false, error: "Mode konversi tidak dikenali." });
    }
    fs.writeFileSync(path.join(CONV_TMP_DIR, outName), outBuf);
    cleanupConvFiles(uploaded);
    return res.json({ ok: true, fileName: outName, sizeBytes: outBuf.length, downloadUrl: "/api/converted-files/" + encodeURIComponent(outName) });
  } catch (err) {
    cleanupConvFiles(uploaded);
    return res.status(400).json({ ok: false, error: "Gagal mengonversi file: " + (err && err.message ? err.message : "kesalahan proses") });
  }
});
app.get("/api/converted-files/:name", (req, res) => {
  const safeName = path.basename(String(req.params.name || ""));
  if (!/^conv_[a-zA-Z0-9_.-]+$/.test(safeName)) return res.status(400).send("Nama file tidak valid");
  const fullPath = path.join(CONV_TMP_DIR, safeName);
  if (!fullPath.startsWith(CONV_TMP_DIR + path.sep) || !fs.existsSync(fullPath)) return res.status(404).send("File tidak ditemukan");
  res.download(fullPath, safeName);
});
app.delete("/api/converted-files/:name", (req, res) => {
  const safeName = path.basename(String(req.params.name || ""));
  if (!/^conv_[a-zA-Z0-9_.-]+$/.test(safeName)) return res.status(400).json({ ok: false, error: "Nama file tidak valid." });
  const fullPath = path.join(CONV_TMP_DIR, safeName);
  if (!fullPath.startsWith(CONV_TMP_DIR + path.sep)) return res.status(400).json({ ok: false, error: "Path file tidak valid." });
  try { if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath); return res.json({ ok: true, deleted: safeName }); } catch (_) { return res.status(500).json({ ok: false, error: "Gagal menghapus file hasil konversi." }); }
});
/* ELVORA-FILE-CONVERTER-END */

app.use(require("express").json());
const __elvoraUsersFile = require("path").join(__dirname, "public", "elvora-users.json");
function __readElvoraUsersSafe() {
  try {
    if (!fs.existsSync(__elvoraUsersFile)) return [];
    const raw = JSON.parse(fs.readFileSync(__elvoraUsersFile, "utf8") || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (_) { return []; }
}
function __writeElvoraUsersSafe(list) {
  try {
    fs.writeFileSync(__elvoraUsersFile, JSON.stringify(Array.isArray(list) ? list : [], null, 2), "utf8");
  } catch (_) {}
}
app.get("/api/elvora-users", (req, res) => {
  res.json({ ok: true, users: __readElvoraUsersSafe() });
});
app.post("/api/elvora-users", (req, res) => {
  const users = Array.isArray(req.body && req.body.users) ? req.body.users : [];
  __writeElvoraUsersSafe(users);
  res.json({ ok: true, count: users.length });
});


const __elvoraDbFile = require("path").join(__dirname, "data", "elvora-db.json");
fs.mkdirSync(require("path").dirname(__elvoraDbFile), { recursive: true });
function __readElvoraDb() {
  try {
    if (!fs.existsSync(__elvoraDbFile)) return { users: [], loginLogs: [] };
    const parsed = JSON.parse(fs.readFileSync(__elvoraDbFile, "utf8") || "{}");
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      loginLogs: Array.isArray(parsed.loginLogs) ? parsed.loginLogs : []
    };
  } catch (_) {
    return { users: [], loginLogs: [] };
  }
}
function __writeElvoraDb(db) {
  try {
    fs.writeFileSync(__elvoraDbFile, JSON.stringify({
      users: Array.isArray(db.users) ? db.users : [],
      loginLogs: Array.isArray(db.loginLogs) ? db.loginLogs : []
    }, null, 2), "utf8");
  } catch (_) {}
}
app.get("/api/elvora-db", (req, res) => {
  res.json({ ok: true, db: __readElvoraDb() });
});
app.post("/api/elvora-login", (req, res) => {
  const payload = (req.body && req.body.user) ? req.body.user : req.body;
  if (!payload || !payload.username) {
    return res.status(400).json({ ok: false, message: "Username wajib ada" });
  }
  const db = __readElvoraDb();
  const uname = String(payload.username).trim();
  const lower = uname.toLowerCase();
  const nowIso = new Date().toISOString();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === lower);
  let savedUser;
  if (idx >= 0) {
    const prev = db.users[idx];
    savedUser = Object.assign({}, prev, payload, {
      username: prev.username || uname,
      loginCount: Number(prev.loginCount || 0) + 1,
      lastLoginAt: nowIso,
      isOnline: true,
      lastSeenAt: nowIso
    });
    db.users[idx] = savedUser;
  } else {
    savedUser = Object.assign({}, payload, {
      username: uname,
      loginCount: 1,
      lastLoginAt: nowIso,
      isOnline: true,
      lastSeenAt: nowIso
    });
    db.users.push(savedUser);
  }
  db.loginLogs.unshift({
    id: savedUser.id || ("ELV-" + Math.floor(10000 + Math.random() * 90000)),
    username: savedUser.username,
    nickname: savedUser.nickname || savedUser.username,
    avatar: savedUser.avatar || "👑",
    loginAt: nowIso
  });
  db.loginLogs = db.loginLogs.slice(0, 100);
  __writeElvoraDb(db);
  res.json({ ok: true, user: savedUser, totalUsers: db.users.length, totalLogs: db.loginLogs.length });
});


/* ELVORA_ADMIN_PRESENCE_START */
function __isUserOnline(u) {
  if (!u || !u.lastSeenAt) return false;
  const diff = Date.now() - Date.parse(u.lastSeenAt);
  return !Number.isNaN(diff) && diff >= 0 && diff <= 25000;
}

app.post("/api/elvora-presence", (req, res) => {
  const b = req.body || {};
  const uname = String(b.username || "").trim();
  if (!uname) return res.status(400).json({ ok: false, message: "username kosong" });
  const lower = uname.toLowerCase();
  const db = __readElvoraDb();
  const nowIso = new Date().toISOString();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === lower);
  const nextGame = typeof b.currentGame === "string" ? b.currentGame.trim() : "";
  if (idx >= 0) {
    const prev = db.users[idx];
    db.users[idx] = Object.assign({}, prev, {
      username: prev.username || uname,
      nickname: b.nickname || prev.nickname || prev.username || uname,
      avatar: b.avatar || prev.avatar || "👑",
      lastSeenAt: nowIso,
      isOnline: true,
      isOnline: true,
      currentGame: b.clearGame ? "" : (nextGame !== "" ? nextGame : (prev.currentGame || ""))
    });
  } else {
    db.users.push({
      username: uname,
      nickname: b.nickname || uname,
      avatar: b.avatar || "👑",
      password: "",
      contact: "",
      loginCount: 0,
      lastLoginAt: "",
      lastSeenAt: nowIso,
      isOnline: true,
      isOnline: true,
      currentGame: b.clearGame ? "" : nextGame
    });
  }
  __writeElvoraDb(db);
  res.json({ ok: true, nowIso });
});

app.post("/api/elvora-admin/update-user", (req, res) => {
  const d = req.body || {};
  const targetLower = String(d.originalUsername || d.username || "").trim().toLowerCase();
  if (!targetLower) return res.status(400).json({ ok: false, message: "Username target wajib diisi" });
  const db = __readElvoraDb();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === targetLower);
  if (idx < 0) return res.status(404).json({ ok: false, message: "User tidak ditemukan" });

  const prev = db.users[idx];
  const updated = Object.assign({}, prev, {
    username: d.username !== undefined ? String(d.username).trim() : prev.username,
    nickname: d.nickname !== undefined ? String(d.nickname).trim() : prev.nickname,
    contact: d.contact !== undefined ? String(d.contact).trim() : prev.contact,
    password: d.password !== undefined ? String(d.password) : (prev.password || "")
  });
  db.users[idx] = updated;
  __writeElvoraDb(db);
  __writeElvoraUsersSafe(db.users);
  res.json({ ok: true, user: updated });
});

app.get("/admin-db", (req, res) => {
  const db = __readElvoraDb();
  const esc = (v) => String(v === undefined || v === null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const onlineCount = db.users.filter(__isUserOnline).length;
  const playingCount = db.users.filter((u) => __isUserOnline(u) && u.currentGame).length;

  const userRows = db.users.map((u, i) => {
    const online = __isUserOnline(u);
    const badge = online
      ? `<span class="badge on">● ONLINE</span>`
      : `<span class="badge off">○ OFFLINE</span>`;
    const gameText = (online && u.currentGame) ? esc(u.currentGame) : "-";
    const passVal = esc(u.password || "");
    return `
      <tr data-idx="${i}">
        <td>${i + 1}</td>
        <td>
          <div>${esc(u.avatar || "👑")} <strong>${esc(u.nickname || "-")}</strong></div>
          <div class="sub">@${esc(u.username || "-")}</div>
        </td>
        <td>${badge}<div class="sub">${u.lastSeenAt ? esc(u.lastSeenAt) : "-"}</div></td>
        <td><span class="game-pill">${gameText}</span></td>
        <td>
          <div class="pass-wrap">
            <span class="pass-mask" id="pm-${i}">${passVal ? "••••••••" : "(kosong)"}</span>
            <span class="pass-plain" id="pp-${i}" style="display:none;">${passVal || "-"}</span>
            <button type="button" class="btn-mini" onclick="togglePass(${i})">Lihat</button>
          </div>
        </td>
        <td>${esc(u.contact || "-")}</td>
        <td>${Number(u.loginCount || 0)}x</td>
        <td><button type="button" class="btn-edit" onclick="openEdit(${i})">Edit</button></td>
      </tr>
    `;
  }).join("") || "<tr><td colspan='8'>Belum ada user tersimpan</td></tr>";

  const logRows = db.loginLogs.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(l.avatar || "👑")} ${esc(l.nickname || l.username)} (@${esc(l.username)})</td>
      <td>${esc(l.loginAt)}</td>
    </tr>
  `).join("") || "<tr><td colspan='3'>Belum ada riwayat login</td></tr>";

  res.send(`<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Elvora Database Viewer</title>
  <style>
    body { font-family: sans-serif; background: #120826; color: #f8fafc; padding: 14px; margin: 0; }
    h2 { color: #facc15; margin: 0 0 6px 0; font-size: 1.1rem; }
    h3 { color: #e879f9; margin: 16px 0 8px 0; font-size: 0.95rem; }
    .sub { font-size: 0.7rem; color: #cbd5e1; margin-top: 2px; word-break: break-all; }
    .stats { font-size: 0.78rem; color: #e9d5ff; margin-bottom: 10px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    button { padding: 7px 12px; border-radius: 8px; border: 0; background: #9333ea; color: #fff; font-weight: bold; cursor: pointer; }
    .btn-mini { padding: 4px 7px; font-size: 0.7rem; background: #3b0764; border: 1px solid #a855f7; }
    .btn-edit { padding: 5px 9px; font-size: 0.72rem; background: #0284c7; }
    .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 10px; }
    table { width: 100%; min-width: 680px; border-collapse: collapse; font-size: 0.76rem; background: #1d0e3b; }
    th, td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: left; vertical-align: middle; }
    th { background: #2e1065; color: #fde047; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: bold; }
    .badge.on { background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid #22c55e; }
    .badge.off { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid #64748b; }
    .game-pill { display: inline-block; padding: 3px 8px; border-radius: 7px; background: rgba(250, 204, 21, 0.14); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.35); }
    .pass-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    #editModal { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.72); z-index: 99; align-items: center; justify-content: center; padding: 14px; }
    #editModal.open { display: flex; }
    .modal-box { width: 100%; max-width: 380px; background: #1e0b3d; border: 1px solid #a855f7; border-radius: 12px; padding: 14px; }
    .field { margin-bottom: 10px; }
    .field label { display: block; font-size: 0.75rem; color: #e9d5ff; margin-bottom: 4px; }
    .field input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid #7e22ce; background: #0f051f; color: #fff; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
    .btn-cancel { background: #475569; }
    .btn-save { background: #16a34a; }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <h2>Database Elvora (${db.users.length} User)</h2>
      <div class="stats">Online: <strong>${onlineCount}</strong> • Sedang Main Game: <strong>${playingCount}</strong></div>
    </div>
    <button onclick="location.reload()">Refresh</button>
  </div>

  <h3>Daftar Akun Tersimpan</h3>
  <div class="table-wrap">
    <table>
      <tr>
        <th>#</th>
        <th>User</th>
        <th>Status</th>
        <th>Game Aktif</th>
        <th>Password</th>
        <th>Kontak</th>
        <th>Login</th>
        <th>Aksi</th>
      </tr>
      ${userRows}
    </table>
  </div>

  <h3>Log Login Terbaru</h3>
  <div class="table-wrap">
    <table>
      <tr><th>#</th><th>User</th><th>Waktu Login</th></tr>
      ${logRows}
    </table>
  </div>

  <div id="editModal" onclick="if(event.target===this)closeEdit()">
    <div class="modal-box">
      <h3 style="margin-top:0;">Edit Akun User</h3>
      <input type="hidden" id="edOrigUsername">
      <div class="field">
        <label>Nickname</label>
        <input type="text" id="edNickname">
      </div>
      <div class="field">
        <label>Username</label>
        <input type="text" id="edUsername">
      </div>
      <div class="field">
        <label>Password</label>
        <input type="text" id="edPassword">
      </div>
      <div class="field">
        <label>Kontak</label>
        <input type="text" id="edContact">
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-cancel" onclick="closeEdit()">Batal</button>
        <button type="button" class="btn-save" onclick="saveEdit()">Simpan</button>
      </div>
    </div>
  </div>

  <script>
    /* ELVORA_ADMIN_AUTOREFRESH */
    setInterval(() => { const m = document.getElementById("editModal"); if (!m || !m.classList.contains("open")) location.reload(); }, 1500);
    const USERS_DATA = ${JSON.stringify(db.users)};
    function togglePass(idx) {
      const m = document.getElementById("pm-" + idx);
      const p = document.getElementById("pp-" + idx);
      if (!m || !p) return;
      const show = p.style.display === "none";
      p.style.display = show ? "inline" : "none";
      m.style.display = show ? "none" : "inline";
    }
    function openEdit(idx) {
      const u = USERS_DATA[idx];
      if (!u) return;
      document.getElementById("edOrigUsername").value = u.username || "";
      document.getElementById("edNickname").value = u.nickname || "";
      document.getElementById("edUsername").value = u.username || "";
      document.getElementById("edPassword").value = u.password || "";
      document.getElementById("edContact").value = u.contact || "";
      document.getElementById("editModal").classList.add("open");
    }
    function closeEdit() {
      document.getElementById("editModal").classList.remove("open");
    }
    async function saveEdit() {
      const body = {
        originalUsername: document.getElementById("edOrigUsername").value,
        nickname: document.getElementById("edNickname").value,
        username: document.getElementById("edUsername").value,
        password: document.getElementById("edPassword").value,
        contact: document.getElementById("edContact").value
      };
      const res = await fetch("/api/elvora-admin/update-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data && data.ok) {
        location.reload();
      } else {
        alert((data && data.message) || "Gagal menyimpan perubahan");
      }
    }
  </script>
</body>
</html>`);
});
/* ELVORA_ADMIN_PRESENCE_END */

/* ELVORA_DUAL_PORT_ADMIN_START */
const __expressAdmin = require("express");
const adminApp = __expressAdmin();
const ADMIN_PORT = Number(process.env.ADMIN_PORT || 3001);
adminApp.use(__expressAdmin.json());

// Blokir /admin-db di port utama (3000) agar terpisah khusus di port admin (3001)
app.use("/admin-db", (req, res) => {
  res.status(404).send("Halaman tidak ditemukan.");
});

adminApp.post("/api/elvora-admin/update-user", (req, res) => {
  const d = req.body || {};
  const targetLower = String(d.originalUsername || d.username || "").trim().toLowerCase();
  if (!targetLower) return res.status(400).json({ ok: false, message: "Username target wajib diisi" });
  const db = __readElvoraDb();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === targetLower);
  if (idx < 0) return res.status(404).json({ ok: false, message: "User tidak ditemukan" });

  const prev = db.users[idx];
  const updated = Object.assign({}, prev, {
    username: d.username !== undefined ? String(d.username).trim() : prev.username,
    nickname: d.nickname !== undefined ? String(d.nickname).trim() : prev.nickname,
    contact: d.contact !== undefined ? String(d.contact).trim() : prev.contact,
    password: d.password !== undefined ? String(d.password) : (prev.password || "")
  });
  db.users[idx] = updated;
  __writeElvoraDb(db);
  res.json({ ok: true, user: updated });
});

adminApp.get(["/", "/admin-db"], (req, res) => {
  const db = __readElvoraDb();
  const esc = (v) => String(v === undefined || v === null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const isOn = (u) => {
    if (!u || !u.lastSeenAt) return false;
    if (u.isOnline === false) return false;
    if (u && u.isOnline === false) return false;
    if (!u || !u.lastSeenAt) return false;
    const diff = Date.now() - Date.parse(u.lastSeenAt);
    return !Number.isNaN(diff) && diff >= 0 && diff <= 25000;
  };

  const onlineCount = db.users.filter(isOn).length;
  const playingCount = db.users.filter((u) => isOn(u) && u.currentGame).length;

  const userRows = db.users.map((u, i) => {
    const online = isOn(u);
    const badge = online
      ? `<span class="badge on">● ONLINE</span>`
      : `<span class="badge off">○ OFFLINE</span>`;
    const gameText = (online && u.currentGame) ? esc(u.currentGame) : "-";
    const passVal = esc(u.password || "");
    return `
      <tr>
        <td>${i + 1}</td>
        <td>
          <div>${esc(u.avatar || "👑")} <strong>${esc(u.nickname || "-")}</strong></div>
          <div class="sub">@${esc(u.username || "-")}</div>
        </td>
        <td>${badge}<div class="sub">${u.lastSeenAt ? esc(u.lastSeenAt) : "-"}</div></td>
        <td><span class="game-pill">${gameText}</span></td>
        <td>
          <div class="pass-wrap">
            <span id="pm-${i}">${passVal ? "••••••••" : "(kosong)"}</span>
            <span id="pp-${i}" style="display:none;">${passVal || "-"}</span>
            <button type="button" class="btn-mini" onclick="togglePass(${i})">Lihat</button>
          </div>
        </td>
        <td>${esc(u.contact || "-")}</td>
        <td>${Number(u.loginCount || 0)}x</td>
        <td><button type="button" class="btn-edit" onclick="openEdit(${i})">Edit</button></td>
      </tr>
    `;
  }).join("") || "<tr><td colspan='8'>Belum ada user tersimpan</td></tr>";

  const logRows = db.loginLogs.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(l.avatar || "👑")} ${esc(l.nickname || l.username)} (@${esc(l.username)})</td>
      <td>${esc(l.loginAt)}</td>
    </tr>
  `).join("") || "<tr><td colspan='3'>Belum ada riwayat login</td></tr>";

  res.send(`<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Elvora Admin Panel</title>
  <style>
    body { font-family: sans-serif; background: #120826; color: #f8fafc; padding: 14px; margin: 0; }
    h2 { color: #facc15; margin: 0 0 6px 0; font-size: 1.1rem; }
    h3 { color: #e879f9; margin: 16px 0 8px 0; font-size: 0.95rem; }
    .sub { font-size: 0.7rem; color: #cbd5e1; margin-top: 2px; word-break: break-all; }
    .stats { font-size: 0.78rem; color: #e9d5ff; margin-bottom: 10px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    button { padding: 7px 12px; border-radius: 8px; border: 0; background: #9333ea; color: #fff; font-weight: bold; cursor: pointer; }
    .btn-mini { padding: 4px 7px; font-size: 0.7rem; background: #3b0764; border: 1px solid #a855f7; }
    .btn-edit { padding: 5px 9px; font-size: 0.72rem; background: #0284c7; }
    .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 10px; }
    table { width: 100%; min-width: 680px; border-collapse: collapse; font-size: 0.76rem; background: #1d0e3b; }
    th, td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: left; vertical-align: middle; }
    th { background: #2e1065; color: #fde047; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: bold; }
    .badge.on { background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid #22c55e; }
    .badge.off { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid #64748b; }
    .game-pill { display: inline-block; padding: 3px 8px; border-radius: 7px; background: rgba(250, 204, 21, 0.14); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.35); }
    .pass-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    #editModal { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.72); z-index: 99; align-items: center; justify-content: center; padding: 14px; }
    #editModal.open { display: flex; }
    .modal-box { width: 100%; max-width: 380px; background: #1e0b3d; border: 1px solid #a855f7; border-radius: 12px; padding: 14px; }
    .field { margin-bottom: 10px; }
    .field label { display: block; font-size: 0.75rem; color: #e9d5ff; margin-bottom: 4px; }
    .field input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid #7e22ce; background: #0f051f; color: #fff; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
    .btn-cancel { background: #475569; }
    .btn-save { background: #16a34a; }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <h2>Admin Elvora (${db.users.length} User)</h2>
      <div class="stats">Online: <strong>${onlineCount}</strong> • Sedang Main Game: <strong>${playingCount}</strong></div>
    </div>
    <button onclick="location.reload()">Refresh</button>
  </div>

  <h3>Daftar Akun & Aktivitas Live</h3>
  <div class="table-wrap">
    <table>
      <tr>
        <th>#</th>
        <th>User</th>
        <th>Status</th>
        <th>Game Aktif</th>
        <th>Password</th>
        <th>Kontak</th>
        <th>Login</th>
        <th>Aksi</th>
      </tr>
      ${userRows}
    </table>
  </div>

  <h3>Log Login Terbaru</h3>
  <div class="table-wrap">
    <table>
      <tr><th>#</th><th>User</th><th>Waktu Login</th></tr>
      ${logRows}
    </table>
  </div>

  <div id="editModal" onclick="if(event.target===this)closeEdit()">
    <div class="modal-box">
      <h3 style="margin-top:0;">Edit Akun User</h3>
      <input type="hidden" id="edOrigUsername">
      <div class="field"><label>Nickname</label><input type="text" id="edNickname"></div>
      <div class="field"><label>Username</label><input type="text" id="edUsername"></div>
      <div class="field"><label>Password</label><input type="text" id="edPassword"></div>
      <div class="field"><label>Kontak</label><input type="text" id="edContact"></div>
      <div class="modal-actions">
        <button type="button" class="btn-cancel" onclick="closeEdit()">Batal</button>
        <button type="button" class="btn-save" onclick="saveEdit()">Simpan</button>
      </div>
    </div>
  </div>

  <script>
    const USERS_DATA = ${JSON.stringify(db.users)};
    function togglePass(idx) {
      const m = document.getElementById("pm-" + idx);
      const p = document.getElementById("pp-" + idx);
      if (!m || !p) return;
      const show = p.style.display === "none";
      p.style.display = show ? "inline" : "none";
      m.style.display = show ? "none" : "inline";
    }
    function openEdit(idx) {
      const u = USERS_DATA[idx];
      if (!u) return;
      document.getElementById("edOrigUsername").value = u.username || "";
      document.getElementById("edNickname").value = u.nickname || "";
      document.getElementById("edUsername").value = u.username || "";
      document.getElementById("edPassword").value = u.password || "";
      document.getElementById("edContact").value = u.contact || "";
      document.getElementById("editModal").classList.add("open");
    }
    function closeEdit() {
      document.getElementById("editModal").classList.remove("open");
    }
    async function saveEdit() {
      const body = {
        originalUsername: document.getElementById("edOrigUsername").value,
        nickname: document.getElementById("edNickname").value,
        username: document.getElementById("edUsername").value,
        password: document.getElementById("edPassword").value,
        contact: document.getElementById("edContact").value
      };
      const res = await fetch("/api/elvora-admin/update-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data && data.ok) {
        location.reload();
      } else {
        alert((data && data.message) || "Gagal menyimpan perubahan");
      }
    }
  </script>
/* ELVORA_ADMIN_LOGOUT_BTN */
  <div style="position:fixed;top:14px;right:14px;z-index:99999;">
    <button id="__elvoraAdminLogoutBtn" onclick="fetch('/api/admin-logout',{method:'POST'}).then(()=>location.reload())" style="padding:8px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);background:#1e293b;color:#f8fafc;font-weight:600;font-size:13px;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,0.35);">Keluar Admin</button>
  </div>
</body>
</html>`);
});

adminApp.listen(ADMIN_PORT, () => {
  console.log(`Panel Admin Elvora jalan di: http://localhost:${ADMIN_PORT}`);
});
/* ELVORA_DUAL_PORT_ADMIN_END */


/* ELVORA_INSTANT_OFFLINE_START */
app.post("/api/elvora-offline", (req, res) => {
  const b = req.body || {};
  const uname = String(b.username || "").trim().toLowerCase();
  if (!uname) return res.json({ ok: true, skipped: true });
  const db = __readElvoraDb();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === uname);
  if (idx >= 0) {
    db.users[idx] = Object.assign({}, db.users[idx], {
      isOnline: false,
      currentGame: "",
      lastOfflineAt: new Date().toISOString()
    });
    __writeElvoraDb(db);
  }
  res.json({ ok: true });
});
/* ELVORA_INSTANT_OFFLINE_END */

/* ELVORA_AUTH_SYNC_START */
try {
  const initDb = __readElvoraDb();
  if (Array.isArray(initDb.users) && initDb.users.length > 0) {
    __writeElvoraUsersSafe(initDb.users);
  }
} catch (_) {}

app.post("/api/elvora-auth-login", (req, res) => {
  const b = req.body || {};
  const uIn = String(b.username || "").trim();
  const pIn = String(b.password || "");
  if (!uIn || !pIn) {
    return res.status(400).json({ ok: false, message: "Isi username & password." });
  }
  const db = __readElvoraDb();
  const lower = uIn.toLowerCase();
  const idx = db.users.findIndex((x) => String(x.username || "").trim().toLowerCase() === lower);
  if (idx < 0 || String(db.users[idx].password || "") !== pIn) {
    return res.status(401).json({ ok: false, message: "Akun belum terdaftar atau password salah." });
  }
  const nowIso = new Date().toISOString();
  const updated = Object.assign({}, db.users[idx], {
    loginCount: Number(db.users[idx].loginCount || 0) + 1,
    lastLoginAt: nowIso,
    lastSeenAt: nowIso,
    isOnline: true
  });
  db.users[idx] = updated;
  db.loginLogs.unshift({
    id: updated.id || ("ELV-" + Math.floor(10000 + Math.random() * 90000)),
    username: updated.username,
    nickname: updated.nickname || updated.username,
    avatar: updated.avatar || "👑",
    loginAt: nowIso
  });
  db.loginLogs = db.loginLogs.slice(0, 100);
  __writeElvoraDb(db);
  __writeElvoraUsersSafe(db.users);
  res.json({ ok: true, user: updated, users: db.users });
});
/* ELVORA_AUTH_SYNC_END */

app.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`Web AI Belajar jalan di: http://localhost:${PORT}`);
  console.log(`========================================\n`);
});
