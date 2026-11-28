const fs = require("fs");
const vm = require("vm");

const htmlPath = "public/index.html";
let html = fs.readFileSync(htmlPath, "utf8");
fs.writeFileSync(htmlPath + ".cleanbak", html);

// Hapus blok marker sebelumnya jika ada
html = html.replace(/\n?<!-- ELVORA-MEDIA-UI-START -->[\s\S]*?<!-- ELVORA-MEDIA-UI-END -->\n?/g, "\n");
html = html.replace(/\n?<!-- ELVORA-MEDIA-MENU-START -->[\s\S]*?<!-- ELVORA-MEDIA-MENU-END -->\n?/g, "\n");

// Bersihkan jika ada <section id="elvora-dl-view"> nyasar tanpa marker
html = html.replace(/\n?<section id="elvora-dl-view"[\s\S]*?<\/section>\n?/g, "\n");

const block = `
<!-- ELVORA-MEDIA-MENU-START -->
<section id="elvora-dl-view" style="display:none;max-width:900px;margin:14px auto 24px auto;padding:14px 16px;border-radius:14px;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;box-shadow:0 4px 14px rgba(15,23,42,0.08);font-size:0.86rem;">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
    <strong style="color:#0f172a;font-size:0.92rem;">⬇️ Downloader (YouTube / TikTok)</strong>
    <span style="font-size:0.72rem;font-weight:600;color:#475569;background:#f1f5f9;padding:3px 8px;border-radius:999px;">MP4 / MP3 • Local Server</span>
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;">
    <input id="elv-dl-url" type="url" placeholder="Tempel link YouTube atau TikTok di sini..." style="flex:1;min-width:190px;padding:9px 11px;border-radius:9px;border:1px solid #94a3b8;background:#f8fafc;color:#0f172a;font-size:0.84rem;outline:none;" />
    <select id="elv-dl-fmt" style="padding:9px 10px;border-radius:9px;border:1px solid #94a3b8;background:#f8fafc;color:#0f172a;font-weight:700;font-size:0.83rem;outline:none;">
      <option value="mp4" style="background:#ffffff;color:#0f172a;">MP4 (Video)</option>
      <option value="mp3" style="background:#ffffff;color:#0f172a;">MP3 (Audio)</option>
    </select>
    <button id="elv-dl-btn" type="button" style="padding:9px 15px;border-radius:9px;border:none;background:#0284c7;color:#ffffff;font-weight:700;font-size:0.84rem;cursor:pointer;">Proses</button>
  </div>
  <div id="elv-dl-status" style="margin-top:9px;font-size:0.78rem;color:#334155;">Siap memproses link yang diizinkan.</div>
  <div id="elv-dl-result" style="margin-top:8px;"></div>
</section>
<script>
/* ELVORA-MEDIA-MENU-SCRIPT-START */
(function () {
  const viewEl = document.getElementById("elvora-dl-view");
  const urlInput = document.getElementById("elv-dl-url");
  const fmtSelect = document.getElementById("elv-dl-fmt");
  const btn = document.getElementById("elv-dl-btn");
  const statusEl = document.getElementById("elv-dl-status");
  const resultEl = document.getElementById("elv-dl-result");
  if (!viewEl || !btn || !urlInput || !fmtSelect || !statusEl || !resultEl) return;

  let hiddenSiblings = [];
  let dlActive = false;

  function getContentContainer() {
    const arcadeCanvas = document.getElementById("volt-arcade-canvas");
    if (arcadeCanvas) {
      let cur = arcadeCanvas.parentElement;
      while (cur && cur.parentElement && cur.parentElement !== document.body) {
        if (cur.parentElement.children.length >= 2) return cur.parentElement;
        cur = cur.parentElement;
      }
      if (cur && cur.parentElement === document.body) return document.body;
    }
    const sections = Array.from(document.querySelectorAll("main, section, .container, #app"));
    for (const s of sections) {
      if (s !== viewEl && s.children.length >= 2) return s;
    }
    return document.body;
  }

  function enterDownloaderMode() {
    const host = getContentContainer();
    if (!dlActive) {
      hiddenSiblings = [];
      Array.from(host.children).forEach(function (ch) {
        if (ch !== viewEl && ch.tagName !== "SCRIPT" && ch.tagName !== "STYLE") {
          const prevDisp = ch.style.display;
          const computed = window.getComputedStyle(ch).display;
          if (computed !== "none") {
            hiddenSiblings.push({ el: ch, prevDisp: prevDisp });
            ch.style.display = "none";
          }
        }
      });
    }
    if (viewEl.parentElement !== host) {
      host.appendChild(viewEl);
    }
    dlActive = true;
    viewEl.style.display = "block";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function exitDownloaderMode() {
    if (!dlActive && viewEl.style.display === "none") return;
    viewEl.style.display = "none";
    dlActive = false;
    hiddenSiblings.forEach(function (item) {
      item.el.style.display = item.prevDisp || "";
    });
    hiddenSiblings = [];
  }

  function closeMenuModal() {
    const allBtns = Array.from(document.querySelectorAll("button"));
    const closeBtn = allBtns.find(function (b) {
      const txt = (b.textContent || "").trim();
      return (txt === "×" || txt === "✕" || txt === "X") && b.offsetParent !== null;
    });
    if (closeBtn) closeBtn.click();
  }

  function injectIntoMenuGrid() {
    if (document.getElementById("elv-grid-dl-btn")) return;
    const buttons = Array.from(document.querySelectorAll("button"));
    const refBtn = buttons.find(function (b) {
      const t = (b.textContent || "").replace(/\\s+/g, " ").trim();
      return t.includes("Makalah & Ringkasan") || t.includes("Mini Arcade");
    });
    if (!refBtn || !refBtn.parentElement) return;

    const dlBtn = refBtn.cloneNode(false);
    dlBtn.id = "elv-grid-dl-btn";
    dlBtn.removeAttribute("onclick");
    dlBtn.style.gridColumn = "";
    dlBtn.innerHTML = "⬇️ Downloader";
    dlBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      closeMenuModal();
      enterDownloaderMode();
    });

    refBtn.parentElement.appendChild(dlBtn);
  }

  injectIntoMenuGrid();
  const observer = new MutationObserver(function () {
    injectIntoMenuGrid();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener("click", function (e) {
    setTimeout(injectIntoMenuGrid, 30);
    const targetBtn = e.target && e.target.closest ? e.target.closest("button") : null;
    if (!targetBtn) return;
    if (targetBtn.id === "elv-grid-dl-btn" || targetBtn.closest("#elvora-dl-view")) return;
    const txt = (targetBtn.textContent || "").replace(/\\s+/g, " ").trim();
    const knownTabs = [
      "Materi", "Chat", "Ngobrol", "Lisan", "Kuis", "Kartu",
      "Snake", "Ular Tangga", "Lab Elektro", "Penjelasan Gerbang",
      "Tes Refleks", "Quick Scratchpad", "CAD Fitment", "Mini Arcade",
      "Makalah & Ringkasan"
    ];
    if (knownTabs.some(function (t) { return txt.includes(t); })) {
      exitDownloaderMode();
    }
  }, true);

  btn.addEventListener("click", async function () {
    const url = (urlInput.value || "").trim();
    const format = fmtSelect.value;
    resultEl.innerHTML = "";
    if (!url) {
      statusEl.textContent = "Masukkan link YouTube atau TikTok terlebih dahulu.";
      return;
    }
    btn.disabled = true;
    btn.textContent = "Memproses...";
    statusEl.textContent = "Sedang mengambil dan menyiapkan file (" + format.toUpperCase() + ")...";

    try {
      const resp = await fetch("/api/media-download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url, format: format })
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        statusEl.textContent = data.error || "Gagal memproses link.";
      } else {
        let note = "File siap diunduh: " + data.fileName;
        if (format === "mp3" && !data.ffmpegAvailable) {
          note += " (ffmpeg belum terpasang, memakai stream audio terbaik yang tersedia).";
        }
        statusEl.textContent = note;
        resultEl.innerHTML = '<a href="' + data.downloadUrl + '" download style="display:inline-block;padding:7px 13px;border-radius:9px;background:#059669;color:#ffffff;font-weight:700;text-decoration:none;font-size:0.8rem;">💾 Unduh File</a>';
      }
    } catch (err) {
      statusEl.textContent = "Terjadi kesalahan jaringan ke server lokal.";
    } finally {
      btn.disabled = false;
      btn.textContent = "Proses";
    }
  });
})();
/* ELVORA-MEDIA-MENU-SCRIPT-END */
</script>
<!-- ELVORA-MEDIA-MENU-END -->
`;

// Cari posisi </body> yang berada di luar blok <script>...</script>
const scriptRanges = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map((m) => [
  m.index,
  m.index + m[0].length
]);

function isInsideScript(pos) {
  return scriptRanges.some(([start, end]) => pos >= start && pos <= end);
}

let insertPos = -1;
let searchFrom = html.length;
while (true) {
  const idx = html.toLowerCase().lastIndexOf("</body>", searchFrom);
  if (idx === -1) break;
  if (!isInsideScript(idx)) {
    insertPos = idx;
    break;
  }
  searchFrom = idx - 1;
}

if (insertPos === -1) {
  throw new Error("Tag </body> asli di luar <script> tidak ditemukan");
}

html = html.slice(0, insertPos) + block + "\n" + html.slice(insertPos);
fs.writeFileSync(htmlPath, html);

[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  new vm.Script(m[1], { filename: "script_" + (i + 1) + ".js" });
  console.log("Script #" + (i + 1) + ": OK");
});
console.log("Berhasil terpasang dengan bersih!");
