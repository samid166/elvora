const fs = require("fs");
const vm = require("vm");
const p = "public/index.html";
let h = fs.readFileSync(p, "utf8");

const marker = "// --- GENERATOR MAKALAH & RINGKASAN ---";
const startIdx = h.indexOf(marker);
if (startIdx !== -1) {
  const endMarker = "})();";
  const endIdx = h.indexOf(endMarker, startIdx);
  if (endIdx !== -1) {
    let block = h.slice(startIdx, endIdx + endMarker.length);
    // Ganti pola regex pemecah baris dengan escape hex \x0d dan \x0a agar aman saat paste
    block = block.replace(
      /\.split\([\s\S]*?\)\.map\(blk => "<p style='text-align:justify; text-indent:28px; margin:0 0 10px 0;'>" \+ escHtml\(blk\)\.replace\([\s\S]*?\) \+ "<\/p>"\)\.join\(""\)/,
      '.split(new RegExp("\\x0d?\\x0a\\x0d?\\x0a")).map(blk => "<p style=\'text-align:justify; text-indent:28px; margin:0 0 10px 0;\'>" + escHtml(blk).replace(new RegExp("\\x0d?\\x0a", "g"), "<br>") + "</p>").join("")'
    );
    h = h.slice(0, startIdx) + block + h.slice(endIdx + endMarker.length);
  }
}

fs.writeFileSync(p, h);

const scripts = [...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
scripts.forEach((m, i) => {
  new vm.Script(m[1], { filename: `script_${i+1}.js` });
  console.log(`Script #${i+1}: OK`);
});
console.log("Tab makalah ada:", h.includes('id="tab-makalah"'));
console.log("mkGenerate ada:", h.includes("window.mkGenerate = async function mkGenerate"));
console.log("mkDownloadDoc ada:", h.includes("window.mkDownloadDoc = function mkDownloadDoc"));
