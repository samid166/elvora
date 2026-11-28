const fs = require("fs");
const vm = require("vm");
const h = fs.readFileSync("public/index.html", "utf8");
const scripts = [...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
scripts.forEach((m, i) => {
  new vm.Script(m[1], { filename: `script_${i+1}.js` });
  console.log(`Script #${i+1}: OK`);
});
console.log("Tab cadfit ada:", h.includes('id="tab-cadfit"'));
console.log("cfCalcBolt ada:", h.includes("window.cfCalcBolt = function cfCalcBolt"));
console.log("cfCalcBox ada:", h.includes("window.cfCalcBox = function cfCalcBox"));
