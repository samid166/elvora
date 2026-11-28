const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const API_KEY = process.env.GEMINI_API_KEY;
const DB_PATH = path.join(__dirname, 'data', 'db.json');

app.use(express.json({ limit: '25mb' }));
app.use(express.static('public'));

// Inisialisasi database lokal JSON
if (!fs.existsSync(DB_PATH)) {
  fs.writeFileSync(DB_PATH, JSON.stringify({ workspaces: [] }, null, 2));
}

function readDB() {
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

// Konfigurasi upload file (PDF, Gambar, TXT)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } });

// Ubah sumber materi (PDF, foto, teks) menjadi format multimodal Gemini
function buildSourceParts(sources) {
  const parts = [{ text: 'Berikut adalah kumpulan materi belajar, modul PDF, foto catatan, dan teks referensi pengguna:' }];
  for (const src of sources) {
    if (src.type === 'text') {
      parts.push({ text: `\n--- SUMBER TEKS: ${src.name} ---\n${src.content}` });
    } else if (src.type === 'file' && fs.existsSync(src.path)) {
      if (src.mimeType === 'text/plain') {
        const txt = fs.readFileSync(src.path, 'utf8');
        parts.push({ text: `\n--- SUMBER FILE: ${src.name} ---\n${txt}` });
      } else {
        const b64 = fs.readFileSync(src.path).toString('base64');
        parts.push({ text: `\n--- SUMBER DOKUMEN/GAMBAR: ${src.name} ---` });
        parts.push({ inlineData: { mimeType: src.mimeType, data: b64 } });
      }
    }
  }
  return parts;
}

async function callGemini(contents, systemInstruction, isJson = false) {
  if (!API_KEY) throw new Error('GEMINI_API_KEY belum diset di Termux!');

  const body = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents
  };

  if (isJson) {
    body.generationConfig = { responseMimeType: 'application/json' };
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }
  );

  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || 'Gagal menghubungi Gemini API');
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

function parseSafeJSON(raw) {
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(cleaned);
}

// --- API ROUTES ---

// List semua matkul/topik
app.get('/api/workspaces', (req, res) => {
  const db = readDB();
  const list = db.workspaces.map(w => ({
    id: w.id,
    title: w.title,
    sourceCount: w.sources.length
  }));
  res.json(list);
});

// Buat matkul/topik baru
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

// Ambil detail satu topik
app.get('/api/workspaces/:id', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  res.json(ws);
});

// Hapus topik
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

// Tambah sumber materi (Upload file atau tempel teks)
app.post('/api/workspaces/:id/sources', upload.single('file'), (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  if (req.file) {
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: req.file.originalname,
      type: 'file',
      path: req.file.path,
      mimeType: req.file.mimetype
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

// Hapus satu sumber materi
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

// 1. Generate Rangkuman Otomatis
app.post('/api/workspaces/:id/summarize', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload minimal 1 materi atau catatan dulu!' });
    }

    const parts = buildSourceParts(ws.sources);
    parts.push({
      text: 'Buatkan rangkuman materi yang terstruktur, lengkap, dan mudah dipahami untuk belajar ujian. Gunakan poin-poin utama, definisi penting, rumus (jika ada), dan kesimpulan inti.'
    });

    const summary = await callGemini(
      [{ role: 'user', parts }],
      'Kamu adalah asisten belajar akademik yang ahli merangkum modul kuliah dan catatan menjadi intisari yang sistematis.'
    );

    ws.summary = summary;
    writeDB(db);
    res.json({ summary });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Chat dengan Materi + Kirim Foto Soal
app.post('/api/workspaces/:id/chat', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

    const { message, imageBase64, imageMime } = req.body;
    const contents = [];

    if (ws.sources.length > 0) {
      contents.push({ role: 'user', parts: buildSourceParts(ws.sources) });
      contents.push({ role: 'model', parts: [{ text: 'Siap, saya sudah membaca seluruh materi referensi Anda. Silakan tanyakan apa saja atau kirim foto soal terkait materi ini.' }] });
    }

    // Masukkan riwayat chat sebelumnya
    for (const msg of ws.chat) {
      contents.push({ role: msg.role, parts: [{ text: msg.text }] });
    }

    // Pesan baru (bisa disertai foto soal)
    const userParts = [{ text: message || 'Tolong jelaskan dan selesaikan soal pada gambar ini langkah demi langkah.' }];
    if (imageBase64 && imageMime) {
      userParts.push({ inlineData: { mimeType: imageMime, data: imageBase64 } });
    }
    contents.push({ role: 'user', parts: userParts });

    const reply = await callGemini(
      contents,
      'Kamu adalah tutor belajar pribadi. Jawab pertanyaan pengguna dengan mengutamakan informasi dari materi referensi yang diberikan. Jika pengguna melampirkan foto soal, bedah langkah demi langkah secara jelas. Jika pertanyaan di luar materi referensi, tetap bantu jawab namun beri catatan bahwa itu pengetahuan tambahan.'
    );

    ws.chat.push({ role: 'user', text: imageBase64 ? `[Foto Soal] ${message}` : message });
    ws.chat.push({ role: 'model', text: reply });
    writeDB(db);

    res.json({ reply, chat: ws.chat });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reset riwayat chat di satu topik
app.delete('/api/workspaces/:id/chat', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (ws) {
    ws.chat = [];
    writeDB(db);
  }
  res.json({ ok: true });
});

// 3. Generator Kuis Pilihan Ganda Otomatis
app.post('/api/workspaces/:id/quiz', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum membuat kuis!' });
    }

    const count = req.body.count || 5;
    const parts = buildSourceParts(ws.sources);
    parts.push({
      text: `Buat ${count} soal pilihan ganda berbasis materi di atas untuk menguji pemahaman mahasiswa. 
Kembalikan HANYA JSON array dengan skema persis seperti ini:
[
  {
    "question": "Teks pertanyaan",
    "options": ["Pilihan A", "Pilihan B", "Pilihan C", "Pilihan D"],
    "answerIndex": 0,
    "explanation": "Penjelasan singkat kenapa jawaban tersebut benar"
  }
]`
    });

    const raw = await callGemini(
      [{ role: 'user', parts }],
      'Kamu adalah pembuat soal ujian akademik. Pastikan soal menguji pemahaman konsep dan jawaban akurat sesuai materi.',
      true
    );

    const quiz = parseSafeJSON(raw);
    ws.quiz = quiz;
    writeDB(db);
    res.json({ quiz });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Generator Flashcards Otomatis
app.post('/api/workspaces/:id/flashcards', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum membuat flashcards!' });
    }

    const parts = buildSourceParts(ws.sources);
    parts.push({
      text: `Ekstrak 8 sampai 10 konsep kunci, istilah teknis, atau rumus penting dari materi di atas menjadi kartu hafalan (flashcards).
Kembalikan HANYA JSON array dengan skema persis seperti ini:
[
  {
    "front": "Istilah / Pertanyaan singkat / Nama Rumus",
    "back": "Definisi / Jawaban ringkas / Rumus dan keterangannya"
  }
]`
    });

    const raw = await callGemini(
      [{ role: 'user', parts }],
      'Kamu adalah spesialis teknik menghafal aktif (active recall). Buat kartu flashcard yang ringkas, padat, dan tepat sasaran.',
      true
    );

    const flashcards = parseSafeJSON(raw);
    ws.flashcards = flashcards;
    writeDB(db);
    res.json({ flashcards });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`Web AI Belajar jalan di: http://localhost:${PORT}`);
  console.log(`========================================\n`);
});
