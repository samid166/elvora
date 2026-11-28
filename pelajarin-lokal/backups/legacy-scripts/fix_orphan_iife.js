const fs = require("fs"), vm = require("vm"), p = "public/index.html";
let h = fs.readFileSync(p, "utf8");
fs.writeFileSync(p + ".obak", h);

// Cari posisi baris mendekati akhir script kedua atau sekitar sisa })(); yatim
const scripts = [...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if (scripts.length >= 2) {
  const s2 = scripts[1][1];
  const lines = s2.split("\n");
  // Cek baris sekitar 4232 atau baris yang cuma berisi })(); tanpa pembuka pasangannya
  for (let i = Math.max(0, lines.length - 40); i < lines.length; i++) {
    if (/^\s*\}\)\(\)\s*;?\s*$/.test(lines[i])) {
      // Pastikan ini bukan penutup blok MJ_SPEC yang sah (biasanya ada openGabutOverlay / mjSwitchView di atasnya)
      const prevChunk = lines.slice(Math.max(0, i - 15), i).join("\n");
      if (!prevChunk.includes("window.closeGabutOverlay")) {
        lines[i] = "";
      }
    }
  }
  const fixedS2 = lines.join("\n");
  const fullMatch = scripts[1][0];
  const openTagEnd = fullMatch.indexOf(">") + 1;
  const closeTagStart = fullMatch.lastIndexOf("</script>");
  const rebuiltTag = fullMatch.slice(0, openTagEnd) + fixedS2 + fullMatch.slice(closeTagStart);
  h = h.slice(0, scripts[1].index) + rebuiltTag + h.slice(scripts[1].index + fullMatch.length);
}

fs.writeFileSync(p, h);
[...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  new vm.Script(m[1], { filename: "script_" + (i + 1) + ".js" });
  console.log("Script #" + (i + 1) + ": OK");
});
console.log("Selesai bersihkan sisa penutup nyangkut");
