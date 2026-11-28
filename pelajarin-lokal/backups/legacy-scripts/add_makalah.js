const fs = require("fs");
const p = "public/index.html";
let h = fs.readFileSync(p, "utf8");

const navTarget = `    <button onclick="switchTab('arcade', this)">🎮 Mini Arcade</button>`;
const navReplacement = `    <button onclick="switchTab('arcade', this)">🎮 Mini Arcade</button>
    <button onclick="switchTab('makalah', this)">📄 Makalah &amp; Ringkasan</button>`;

if (!h.includes(navTarget)) {
  throw new Error("Tombol nav arcade tidak ketemu");
}
if (!h.includes("switchTab('makalah'")) {
  h = h.replace(navTarget, navReplacement);
}

const sectionAnchor = `  <!-- TAB 13: CAD FITMENT & DIMENSION CHECKLIST -->`;
if (!h.includes(sectionAnchor)) {
  throw new Error("Anchor TAB 13 tidak ketemu");
}

const mkSection = `  <!-- TAB 15: GENERATOR MAKALAH & RINGKASAN -->
  <section id="tab-makalah" class="tab-panel">
    <div class="card">
      <h2>📄 Generator Makalah &amp; Ringkasan</h2>
      <p class="muted">Isi identitas, masukkan materi, generate makalah atau ringkasan dengan AI, lalu download langsung.</p>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px; margin-top:12px;">
        <label style="font-size:0.8rem;">Jenis Dokumen
          <select id="mk-mode" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.55); color:inherit;">
            <option value="makalah">Makalah Lengkap (Bab I - III)</option>
            <option value="ringkasan">Ringkasan Materi Terstruktur</option>
          </select>
        </label>
        <label style="font-size:0.8rem;">Judul Makalah / Ringkasan
          <input id="mk-judul" type="text" placeholder="Contoh: Rangkaian Adder-Subtractor 4-Bit" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
        <label style="font-size:0.8rem;">Nama Lengkap
          <input id="mk-nama" type="text" placeholder="Nama mahasiswa" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
        <label style="font-size:0.8rem;">NPM / NIM
          <input id="mk-npm" type="text" placeholder="Nomor pokok mahasiswa" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
        <label style="font-size:0.8rem;">Kelas
          <input id="mk-kelas" type="text" placeholder="Contoh: 3B / Tre B" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
        <label style="font-size:0.8rem;">Mata Kuliah
          <input id="mk-matkul" type="text" placeholder="Nama mata kuliah" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
        <label style="font-size:0.8rem;">Dosen Pengampu
          <input id="mk-dosen" type="text" placeholder="Nama dosen (opsional)" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
        <label style="font-size:0.8rem;">Prodi / Kampus
          <input id="mk-instansi" type="text" placeholder="Prodi / Jurusan / Kampus" oninput="mkSaveMeta()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
        </label>
      </div>

      <div style="margin-top:12px;">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
          <label for="mk-materi" style="font-size:0.84rem; font-weight:600;">Materi Sumber</label>
          <button type="button" class="btn-sec" onclick="mkLoadFromWorkspace()" style="padding:5px 10px; font-size:0.8rem;">📥 Ambil dari Materi Aktif</button>
        </div>
        <textarea id="mk-materi" placeholder="Tempel atau tulis materi yang ingin dijadikan makalah atau ringkasan di sini..." style="width:100%; min-height:130px; padding:10px; border-radius:10px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit; font-family:inherit; font-size:0.9rem; resize:vertical;"></textarea>
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; align-items:center;">
        <button id="mk-gen-btn" type="button" class="btn" onclick="mkGenerate()">✨ Buat dengan AI</button>
        <button type="button" class="btn-sec" onclick="mkDownloadDoc()">📥 Download .doc</button>
        <button type="button" class="btn-sec" onclick="mkDownloadMd()">📥 Download .md</button>
        <span id="mk-status" class="muted" style="font-size:0.82rem;">Identitas tersimpan otomatis</span>
      </div>

      <div style="margin-top:12px;">
        <label for="mk-output" style="display:block; font-size:0.84rem; font-weight:600; margin-bottom:6px;">Hasil Makalah / Ringkasan (Bisa Diedit Sebelum Download)</label>
        <textarea id="mk-output" placeholder="Hasil makalah atau ringkasan akan muncul di sini..." style="width:100%; min-height:240px; padding:12px; border-radius:10px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.55); color:inherit; font-family:inherit; font-size:0.92rem; line-height:1.55; resize:vertical;"></textarea>
      </div>
    </div>
  </section>

`;

if (!h.includes('id="tab-makalah"')) {
  h = h.replace(sectionAnchor, mkSection + sectionAnchor);
}

const mkScript = `
    // --- GENERATOR MAKALAH & RINGKASAN ---
    (function () {
      const MK_META_KEY = "volt_makalah_meta_v1";

      function getMeta() {
        return {
          judul: (document.getElementById("mk-judul")?.value || "").trim(),
          nama: (document.getElementById("mk-nama")?.value || "").trim(),
          npm: (document.getElementById("mk-npm")?.value || "").trim(),
          kelas: (document.getElementById("mk-kelas")?.value || "").trim(),
          matkul: (document.getElementById("mk-matkul")?.value || "").trim(),
          dosen: (document.getElementById("mk-dosen")?.value || "").trim(),
          instansi: (document.getElementById("mk-instansi")?.value || "").trim()
        };
      }

      window.mkSaveMeta = function mkSaveMeta() {
        try {
          localStorage.setItem(MK_META_KEY, JSON.stringify(getMeta()));
        } catch (_) {}
      };

      function loadMeta() {
        try {
          const raw = localStorage.getItem(MK_META_KEY);
          if (!raw) return;
          const d = JSON.parse(raw);
          const map = {
            "mk-judul": d.judul,
            "mk-nama": d.nama,
            "mk-npm": d.npm,
            "mk-kelas": d.kelas,
            "mk-matkul": d.matkul,
            "mk-dosen": d.dosen,
            "mk-instansi": d.instansi
          };
          Object.keys(map).forEach(id => {
            const el = document.getElementById(id);
            if (el && typeof map[id] === "string") el.value = map[id];
          });
        } catch (_) {}
      }

      function setStatus(msg) {
        const el = document.getElementById("mk-status");
        if (el) el.textContent = msg;
      }

      window.mkLoadFromWorkspace = function mkLoadFromWorkspace() {
        const ws = window.currentWs || (typeof currentWs !== "undefined" ? currentWs : null);
        const ta = document.getElementById("mk-materi");
        if (!ta) return;

        let parts = [];
        if (ws) {
          const judulEl = document.getElementById("mk-judul");
          if (judulEl && !judulEl.value.trim() && ws.title) {
            judulEl.value = ws.title;
            window.mkSaveMeta();
          }
          if (ws.summary) parts.push(String(ws.summary).trim());
          if (Array.isArray(ws.sources) && ws.sources.length) {
            ws.sources.forEach(s => {
              const txt = (s && (s.content || s.text || s.summary || s.title)) || "";
              if (txt) parts.push(String(txt).trim());
            });
          }
        }
        if (!parts.length) {
          const domSrc = document.getElementById("materi-summary") || document.getElementById("summary-box");
          if (domSrc && domSrc.innerText && domSrc.innerText.trim()) {
            parts.push(domSrc.innerText.trim());
          }
        }

        if (!parts.length) {
          setStatus("Belum ada materi di workspace aktif. Tempel materi secara manual.");
          return;
        }
        ta.value = parts.join(String.fromCharCode(10, 10));
        setStatus("Materi dari workspace aktif berhasil dimuat.");
      };

      function buildPrompt(meta, mode, materi) {
        const nl = String.fromCharCode(10);
        const idLines = [
          "Judul: " + (meta.judul || "Pembahasan Materi Kuliah"),
          "Nama: " + (meta.nama || "-"),
          "NPM: " + (meta.npm || "-"),
          "Kelas: " + (meta.kelas || "-"),
          "Mata Kuliah: " + (meta.matkul || "-"),
          "Dosen Pengampu: " + (meta.dosen || "-"),
          "Prodi / Kampus: " + (meta.instansi || "-")
        ].join(nl);

        if (mode === "ringkasan") {
          return [
            "Buatkan RINGKASAN MATERI yang terstruktur, jelas, dan rapi dalam Bahasa Indonesia berdasarkan materi di bawah ini.",
            "Sertakan bagian: Ringkasan Eksekutif, Poin-Poin Utama, Penjelasan Konsep Kunci, dan Kesimpulan Singkat.",
            "Jangan mengarang fakta di luar materi sumber.",
            "",
            "IDENTITAS:",
            idLines,
            "",
            "MATERI SUMBER:",
            materi
          ].join(nl);
        }

        return [
          "Buatkan MAKALAH KULIAH yang runtut, formal, dan terstruktur dalam Bahasa Indonesia berdasarkan materi di bawah ini.",
          "Gunakan struktur: KATA PENGANTAR, BAB I PENDAHULUAN (Latar Belakang, Rumusan Masalah, Tujuan Penulisan), BAB II PEMBAHASAN (dipecah per sub-topik yang jelas), BAB III PENUTUP (Kesimpulan dan Saran), serta DAFTAR PUSTAKA/REFERENSI.",
          "Sesuaikan isi dengan identitas mahasiswa dan mata kuliah jika relevan, serta setia pada materi sumber.",
          "",
          "IDENTITAS:",
          idLines,
          "",
          "MATERI SUMBER:",
          materi
        ].join(nl);
      }

      async function callAiForMakalah(promptText) {
        const ws = window.currentWs || (typeof currentWs !== "undefined" ? currentWs : null);
        const doFetch = async (url, bodyObj) => {
          const r = typeof fetchWithTimeout === "function"
            ? await fetchWithTimeout(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(bodyObj)
              })
            : await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(bodyObj)
              });
          if (!r.ok) {
            const errTxt = await r.text().catch(() => "");
            throw new Error("HTTP " + r.status + (errTxt ? ": " + errTxt.slice(0, 120) : ""));
          }
          return await r.json();
        };

        let data = null;
        if (ws && ws.id) {
          data = await doFetch("/api/workspaces/" + encodeURIComponent(ws.id) + "/chat", {
            message: promptText,
            history: []
          });
        } else {
          data = await doFetch("/api/chat", {
            message: promptText,
            history: []
          });
        }

        if (!data) return "";
        if (typeof data === "string") return data;
        if (typeof data.reply === "string") return data.reply;
        if (typeof data.response === "string") return data.response;
        if (typeof data.answer === "string") return data.answer;
        if (typeof data.text === "string") return data.text;
        if (typeof data.content === "string") return data.content;
        if (Array.isArray(data.chat) && data.chat.length) {
          const last = data.chat[data.chat.length - 1];
          if (last && typeof last.text === "string") return last.text;
        }
        return JSON.stringify(data, null, 2);
      }

      window.mkGenerate = async function mkGenerate() {
        const materi = (document.getElementById("mk-materi")?.value || "").trim();
        const outEl = document.getElementById("mk-output");
        const btn = document.getElementById("mk-gen-btn");
        if (!materi) {
          setStatus("Isi atau ambil materi sumber terlebih dahulu.");
          return;
        }
        window.mkSaveMeta();
        const meta = getMeta();
        const mode = document.getElementById("mk-mode")?.value || "makalah";

        if (btn) btn.disabled = true;
        setStatus("Sedang menyusun dengan AI...");
        try {
          const result = await callAiForMakalah(buildPrompt(meta, mode, materi));
          if (outEl) outEl.value = (result || "").trim();
          setStatus("Selesai dibuat. Silakan cek/edit lalu download.");
        } catch (err) {
          setStatus("Gagal generate: " + (err && err.message ? err.message : "terjadi kesalahan"));
        } finally {
          if (btn) btn.disabled = false;
        }
      };

      function escHtml(s) {
        return String(s || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }

      function slugName(meta, mode) {
        const base = (meta.judul || meta.matkul || mode || "dokumen")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");
        return base || "dokumen-kuliah";
      }

      function composeFullText(meta, mode, bodyText) {
        const nl = String.fromCharCode(10);
        const label = mode === "ringkasan" ? "RINGKASAN MATERI" : "MAKALAH";
        const header = [
          label + ": " + (meta.judul || "Tanpa Judul"),
          "Nama        : " + (meta.nama || "-"),
          "NPM         : " + (meta.npm || "-"),
          "Kelas       : " + (meta.kelas || "-"),
          "Mata Kuliah : " + (meta.matkul || "-"),
          "Dosen       : " + (meta.dosen || "-"),
          "Instansi    : " + (meta.instansi || "-"),
          "========================================"
        ].join(nl);
        return header + nl + nl + bodyText;
      }

      function triggerDownload(filename, mimeType, content) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }

      window.mkDownloadMd = function mkDownloadMd() {
        const bodyText = (document.getElementById("mk-output")?.value || "").trim();
        if (!bodyText) {
          setStatus("Belum ada isi makalah/ringkasan untuk didownload.");
          return;
        }
        const meta = getMeta();
        const mode = document.getElementById("mk-mode")?.value || "makalah";
        const full = composeFullText(meta, mode, bodyText);
        triggerDownload(slugName(meta, mode) + ".md", "text/markdown;charset=utf-8", full);
        setStatus("File .md berhasil didownload.");
      };

      window.mkDownloadDoc = function mkDownloadDoc() {
        const bodyText = (document.getElementById("mk-output")?.value || "").trim();
        if (!bodyText) {
          setStatus("Belum ada isi makalah/ringkasan untuk didownload.");
          return;
        }
        const meta = getMeta();
        const mode = document.getElementById("mk-mode")?.value || "makalah";
        const titleText = meta.judul || (mode === "ringkasan" ? "Ringkasan Materi" : "Makalah");
        const paragraphsHtml = bodyText
          .split(/\r?\n\r?\n/)
          .map(blk => "<p style='text-align:justify; text-indent:28px; margin:0 0 10px 0;'>" + escHtml(blk).replace(/\r?\n/g, "<br>") + "</p>")
          .join("");

        const docHtml = [
          "<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>",
          "<head><meta charset='utf-8'><title>" + escHtml(titleText) + "</title></head>",
          "<body style='font-family:\"Times New Roman\", Times, serif; font-size:12pt; line-height:1.5; margin:2.5cm;'>",
          "<div style='text-align:center; margin-bottom:28px; border-bottom:1px solid #888; padding-bottom:18px;'>",
          "<h2 style='margin:0 0 8px 0; text-transform:uppercase;'>" + escHtml(titleText) + "</h2>",
          (meta.matkul ? "<div style='margin:3px 0;'><b>Mata Kuliah:</b> " + escHtml(meta.matkul) + "</div>" : ""),
          (meta.dosen ? "<div style='margin:3px 0;'><b>Dosen Pengampu:</b> " + escHtml(meta.dosen) + "</div>" : ""),
          "<div style='margin:12px 0 3px 0;'><b>Nama:</b> " + escHtml(meta.nama || "-") + " &nbsp;|&nbsp; <b>NPM:</b> " + escHtml(meta.npm || "-") + "</div>",
          (meta.kelas ? "<div style='margin:3px 0;'><b>Kelas:</b> " + escHtml(meta.kelas) + "</div>" : ""),
          (meta.instansi ? "<div style='margin:3px 0;'><b>" + escHtml(meta.instansi) + "</b></div>" : ""),
          "</div>",
          paragraphsHtml,
          "</body></html>"
        ].join("");

        triggerDownload(slugName(meta, mode) + ".doc", "application/msword;charset=utf-8", docHtml);
        setStatus("File .doc berhasil didownload.");
      };

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", loadMeta);
      } else {
        loadMeta();
      }
    })();
`;

if (!h.includes("window.mkGenerate = async function mkGenerate")) {
  const lastScriptEnd = h.lastIndexOf("</script>");
  if (lastScriptEnd === -1) throw new Error("Tag </script> tidak ketemu");
  h = h.slice(0, lastScriptEnd) + String.fromCharCode(10) + mkScript + String.fromCharCode(10) + "  " + h.slice(lastScriptEnd);
}

fs.writeFileSync(p, h);
console.log("Berhasil pasang fitur Makalah & Ringkasan");
