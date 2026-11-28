const fs = require("fs");
const p = "public/index.html";
let h = fs.readFileSync(p, "utf8");

const navTarget = `    <button onclick="switchTab('scratch', this)">📝 Quick Scratchpad</button>`;
const navReplacement = `    <button onclick="switchTab('scratch', this)">📝 Quick Scratchpad</button>
    <button onclick="switchTab('cadfit', this)">📐 CAD Fitment</button>`;

if (!h.includes(navTarget)) {
  throw new Error("Tombol nav scratch tidak ketemu");
}
if (!h.includes('onclick="switchTab(\'cadfit\', this)"')) {
  h = h.replace(navTarget, navReplacement);
}

const sectionTarget = `  </section>
  </main>`;

const cadSection = `  </section>

  <!-- TAB 13: CAD FITMENT & DIMENSION CHECKLIST -->
  <section id="tab-cadfit" class="tab-panel">
    <div class="card">
      <h2>📐 CAD Fitment &amp; Dimension Checklist</h2>
      <p class="muted">Hitung kelonggaran baut, margin bracket/housing, dan checklist fitment komponen (tersimpan otomatis di browser).</p>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:12px; margin-top:12px;">
        <div class="card" style="margin:0; padding:12px;">
          <h3 style="margin:0 0 8px 0; font-size:0.98rem;">🔩 Kalkulator Lubang &amp; Edge Distance</h3>
          <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px;">
            <label style="font-size:0.8rem;">Diameter Baut (mm)
              <input id="cf-bolt" type="number" step="0.1" value="3" oninput="cfCalcBolt()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
            <label style="font-size:0.8rem;">Clearance (mm)
              <input id="cf-clear" type="number" step="0.05" value="0.3" oninput="cfCalcBolt()" style="width:100%; margin-top:4px; padding:7px 9px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
          </div>
          <div id="cf-bolt-out" style="margin-top:10px; padding:9px 10px; border-radius:9px; background:rgba(15,23,42,0.35); font-size:0.84rem; line-height:1.5;"></div>
        </div>

        <div class="card" style="margin:0; padding:12px;">
          <h3 style="margin:0 0 8px 0; font-size:0.98rem;">📦 Kalkulator Offset Bracket / Housing</h3>
          <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px;">
            <label style="font-size:0.78rem;">P (mm)
              <input id="cf-p" type="number" step="0.5" value="68.6" oninput="cfCalcBox()" style="width:100%; margin-top:4px; padding:6px 8px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
            <label style="font-size:0.78rem;">L (mm)
              <input id="cf-l" type="number" step="0.5" value="53.4" oninput="cfCalcBox()" style="width:100%; margin-top:4px; padding:6px 8px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
            <label style="font-size:0.78rem;">T (mm)
              <input id="cf-t" type="number" step="0.5" value="14" oninput="cfCalcBox()" style="width:100%; margin-top:4px; padding:6px 8px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
          </div>
          <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; margin-top:8px;">
            <label style="font-size:0.78rem;">Margin Celah/Sisi (mm)
              <input id="cf-gap" type="number" step="0.2" value="1.0" oninput="cfCalcBox()" style="width:100%; margin-top:4px; padding:6px 8px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
            <label style="font-size:0.78rem;">Tebal Dinding (mm)
              <input id="cf-wall" type="number" step="0.2" value="2.5" oninput="cfCalcBox()" style="width:100%; margin-top:4px; padding:6px 8px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
            </label>
          </div>
          <div id="cf-box-out" style="margin-top:10px; padding:9px 10px; border-radius:9px; background:rgba(15,23,42,0.35); font-size:0.84rem; line-height:1.5;"></div>
        </div>
      </div>

      <div class="card" style="margin:12px 0 0 0; padding:12px;">
        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
          <h3 style="margin:0; font-size:0.98rem;">✅ Checklist Fitment &amp; Mini BOM</h3>
          <div style="display:flex; gap:8px;">
            <button class="btn-sec" onclick="cfCopySummary()">📋 Salin Ringkasan</button>
            <button class="btn-sec" onclick="cfClearItems()">🗑️ Hapus Semua</button>
          </div>
        </div>
        <div style="display:flex; gap:8px; margin-bottom:10px;">
          <input id="cf-item-input" type="text" placeholder="Contoh: Baut M3x10 (4x) + spacer 3mm..." onkeydown="if(event.key==='Enter')cfAddItem()" style="flex:1; min-width:0; padding:8px 10px; border-radius:8px; border:1px solid rgba(148,163,184,0.35); background:rgba(15,23,42,0.45); color:inherit;" />
          <button class="btn" onclick="cfAddItem()">+ Tambah</button>
        </div>
        <div id="cf-list" style="display:flex; flex-direction:column; gap:6px;"></div>
        <div id="cf-status" class="muted" style="font-size:0.8rem; margin-top:8px;"></div>
      </div>
    </div>
  </section>
  </main>`;

if (!h.includes('id="tab-cadfit"')) {
  if (!h.includes(sectionTarget)) {
    throw new Error("Penutup tab-scratch dan </main> tidak ketemu");
  }
  h = h.replace(sectionTarget, cadSection);
}

const cfScript = `
    // --- CAD FITMENT & DIMENSION CHECKLIST ---
    (function () {
      const CF_KEY = "volt_cadfit_items_v1";

      function fmtNum(v) {
        return Number(v.toFixed(2)).toString();
      }

      window.cfCalcBolt = function cfCalcBolt() {
        const bolt = Math.max(0, parseFloat(document.getElementById("cf-bolt")?.value) || 0);
        const clr = Math.max(0, parseFloat(document.getElementById("cf-clear")?.value) || 0);
        const hole = bolt + clr;
        const minEdge = hole * 1.5;
        const out = document.getElementById("cf-bolt-out");
        if (out) {
          out.innerHTML =
            "Lubang bor disarankan: <b>" + fmtNum(hole) + " mm</b><br>" +
            "Jarak pusat ke tepi min. (1.5x): <b>" + fmtNum(minEdge) + " mm</b>";
        }
      };

      window.cfCalcBox = function cfCalcBox() {
        const p = Math.max(0, parseFloat(document.getElementById("cf-p")?.value) || 0);
        const l = Math.max(0, parseFloat(document.getElementById("cf-l")?.value) || 0);
        const t = Math.max(0, parseFloat(document.getElementById("cf-t")?.value) || 0);
        const gap = Math.max(0, parseFloat(document.getElementById("cf-gap")?.value) || 0);
        const wall = Math.max(0, parseFloat(document.getElementById("cf-wall")?.value) || 0);

        const inP = p + gap * 2;
        const inL = l + gap * 2;
        const inT = t + gap;
        const outP = inP + wall * 2;
        const outL = inL + wall * 2;
        const outT = inT + wall;

        const out = document.getElementById("cf-box-out");
        if (out) {
          out.innerHTML =
            "Rongga dalam: <b>" + fmtNum(inP) + " × " + fmtNum(inL) + " × " + fmtNum(inT) + " mm</b><br>" +
            "Dimensi luar: <b>" + fmtNum(outP) + " × " + fmtNum(outL) + " × " + fmtNum(outT) + " mm</b>";
        }
      };

      function loadCfItems() {
        try {
          const raw = localStorage.getItem(CF_KEY);
          const parsed = raw ? JSON.parse(raw) : null;
          if (Array.isArray(parsed)) return parsed;
        } catch (_) {}
        return [
          { text: "Cek clearance lubang baut & dudukan modul", done: false },
          { text: "Cek jarak aman tepi plat / bracket", done: false }
        ];
      }

      function saveCfItems(items) {
        try { localStorage.setItem(CF_KEY, JSON.stringify(items)); } catch (_) {}
      }

      function renderCfItems() {
        const listEl = document.getElementById("cf-list");
        const statusEl = document.getElementById("cf-status");
        const items = loadCfItems();
        if (!listEl) return;

        if (!items.length) {
          listEl.innerHTML = '<div class="muted" style="font-size:0.84rem;">Belum ada item fitment. Tambahkan di atas.</div>';
          if (statusEl) statusEl.textContent = "0 item";
          return;
        }

        listEl.innerHTML = "";
        items.forEach((item, idx) => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; background:rgba(15,23,42,0.3); font-size:0.86rem;";

          const left = document.createElement("label");
          left.style.cssText = "display:flex; align-items:center; gap:8px; flex:1; min-width:0; cursor:pointer;";

          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = !!item.done;
          cb.onchange = () => {
            const cur = loadCfItems();
            if (cur[idx]) {
              cur[idx].done = cb.checked;
              saveCfItems(cur);
              renderCfItems();
            }
          };

          const span = document.createElement("span");
          span.textContent = item.text;
          span.style.wordBreak = "break-word";
          if (item.done) {
            span.style.textDecoration = "line-through";
            span.style.opacity = "0.65";
          }

          left.appendChild(cb);
          left.appendChild(span);

          const delBtn = document.createElement("button");
          delBtn.className = "btn-sec";
          delBtn.textContent = "✕";
          delBtn.style.cssText = "padding:3px 8px; font-size:0.78rem;";
          delBtn.onclick = () => {
            const cur = loadCfItems();
            cur.splice(idx, 1);
            saveCfItems(cur);
            renderCfItems();
          };

          row.appendChild(left);
          row.appendChild(delBtn);
          listEl.appendChild(row);
        });

        const doneCount = items.filter(i => i.done).length;
        if (statusEl) statusEl.textContent = doneCount + "/" + items.length + " item selesai dicek";
      }

      window.cfAddItem = function cfAddItem() {
        const inp = document.getElementById("cf-item-input");
        if (!inp) return;
        const val = inp.value.trim();
        if (!val) return;
        const items = loadCfItems();
        items.push({ text: val, done: false });
        saveCfItems(items);
        inp.value = "";
        renderCfItems();
      };

      window.cfClearItems = function cfClearItems() {
        saveCfItems([]);
        renderCfItems();
      };

      window.cfCopySummary = function cfCopySummary() {
        const boltOut = document.getElementById("cf-bolt-out")?.innerText || "";
        const boxOut = document.getElementById("cf-box-out")?.innerText || "";
        const items = loadCfItems().map(i => (i.done ? "[x] " : "[ ] ") + i.text).join("\n");
        const text = "=== CAD FITMENT SUMMARY ===\n" + boltOut + "\n" + boxOut + (items ? "\nChecklist:\n" + items : "");
        const st = document.getElementById("cf-status");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => {
            if (st) st.textContent = "Ringkasan CAD Fitment berhasil disalin.";
          }).catch(() => {
            if (st) st.textContent = "Gagal menyalin otomatis, salin manual dari layar.";
          });
        } else if (st) {
          st.textContent = "Clipboard tidak tersedia di browser ini.";
        }
      };

      function initCadFit() {
        window.cfCalcBolt();
        window.cfCalcBox();
        renderCfItems();
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initCadFit);
      } else {
        initCadFit();
      }
    })();
`;

if (!h.includes("window.cfCalcBolt = function cfCalcBolt")) {
  const lastScriptEnd = h.lastIndexOf("</script>");
  if (lastScriptEnd === -1) throw new Error("Tag </script> tidak ketemu");
  h = h.slice(0, lastScriptEnd) + "\n" + cfScript + "\n  " + h.slice(lastScriptEnd);
}

fs.writeFileSync(p, h);
console.log("Berhasil pasang fitur #6: CAD Fitment & Dimension Checklist");
