const fs = require("fs");
const vm = require("vm");
const p = "public/index.html";
let h = fs.readFileSync(p, "utf8");

// Ganti newline literal di dalam .join(...) agar tidak pernah pecah saat paste
h = h.replace(/\.join\("\s*\n\s*"\)/g, ".join(String.fromCharCode(10))");
fs.writeFileSync(p, h);

const scripts = [...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
scripts.forEach((m, i) => {
  new vm.Script(m[1], { filename: `script_${i+1}.js` });
  console.log(`Script #${i+1}: OK`);
});
console.log("Tab cadfit ada:", h.includes('id="tab-cadfit"'));
console.log("cfCalcBolt ada:", h.includes("window.cfCalcBolt = function cfCalcBolt"));
console.log("cfCalcBox ada:", h.includes("window.cfCalcBox = function cfCalcBox"));
