const fs = require("fs"), vm = require("vm"), p = "public/index.html";
let h = fs.readFileSync(p, "utf8");
fs.writeFileSync(p + ".oebak", h);

h = h.replace(/function hardResetSettingsUi\(\)[\s\S]*?window\.addEventListener\("keydown"[\s\S]*?\}\s*\)\s*,\s*true\s*\)\s*;\s*/g, "");
h = h.replace(/function forceCleanupModals\(\)[\s\S]*?\}\s*,\s*true\s*\)\s*;\s*/g, "");

const cleanBridge = `
  function resetSettingsInlineStyles() {
    const sm = document.getElementById("settings-modal");
    if (!sm) return;
    sm.style.removeProperty("display");
    sm.style.removeProperty("pointer-events");
    sm.style.removeProperty("visibility");
    sm.style.removeProperty("opacity");
    sm.querySelectorAll("*").forEach((child) => {
      if (child && child.style) {
        child.style.removeProperty("pointer-events");
      }
    });
  }

  window.addEventListener("click", function (ev) {
    const gearBtn = ev.target && ev.target.closest ? ev.target.closest('button[onclick*="openSettings"]') : null;
    if (gearBtn) {
      resetSettingsInlineStyles();
      if (typeof window.openSettings === "function") {
        setTimeout(() => {
          const sm = document.getElementById("settings-modal");
          if (sm && !sm.classList.contains("open")) {
            try { window.openSettings(); } catch (_) {}
          }
        }, 10);
      }
    }
  }, true);
`;

const anchor = "window.openGabutOverlay = function () {";
const aIdx = h.indexOf(anchor);
if (aIdx === -1) throw new Error("window.openGabutOverlay tidak ditemukan");

if (!h.includes("function resetSettingsInlineStyles()")) {
  h = h.slice(0, aIdx) + cleanBridge + "\n  " + h.slice(aIdx);
}

h = h.replace(
  /window\.openGabutOverlay = function \(\) \{[\s\S]*?\n  \};/,
  `window.openGabutOverlay = function () {
    const sm = document.getElementById("settings-modal");
    if (typeof window.closeSettings === "function") {
      try { window.closeSettings(); } catch (_) {}
    } else if (sm) {
      sm.classList.remove("open");
    }
    resetSettingsInlineStyles();
    const ov = document.getElementById("volt-gabut-overlay");
    if (!ov) return;
    ov.style.display = "block";
    mjSwitchView("embed");
  };`
);

h = h.replace(
  /window\.closeGabutOverlay = function \(\) \{[\s\S]*?\n  \};/,
  `window.closeGabutOverlay = function () {
    const ov = document.getElementById("volt-gabut-overlay");
    if (ov) ov.style.display = "none";
    resetSettingsInlineStyles();
  };`
);

fs.writeFileSync(p, h);
[...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  new vm.Script(m[1], { filename: "script_" + (i + 1) + ".js" });
  console.log("Script #" + (i + 1) + ": OK");
});
console.log("Selesai bersihkan inline style & perbaiki buka/tutup Pengaturan");
