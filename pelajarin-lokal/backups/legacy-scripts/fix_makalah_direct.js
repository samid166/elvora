const fs = require("fs");
const vm = require("vm");
const p = "public/index.html";
let h = fs.readFileSync(p, "utf8");

const marker = "// --- GENERATOR MAKALAH & RINGKASAN ---";
const startIdx = h.indexOf(marker);
if (startIdx !== -1) {
  const splitPos = h.indexOf(".split(/", startIdx);
  const joinToken = '.join("")';
  const joinPos = splitPos !== -1 ? h.indexOf(joinToken, splitPos) : -1;
  if (splitPos !== -1 && joinPos !== -1) {
    const cleanExpr =
      '.split(String.fromCharCode(10, 10)).map(blk => "<p style=\'text-align:justify; text-indent:28px; margin:0 0 10px 0;\'>" + escHtml(blk).split(String.fromCharCode(13)).join("").split(String.fromCharCode(10)).join("<br>") + "</p>").join("")';
    h = h.slice(0, splitPos) + cleanExpr + h.slice(joinPos + joinToken.length);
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
