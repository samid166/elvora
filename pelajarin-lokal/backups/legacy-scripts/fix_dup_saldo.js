const fs = require("fs"), vm = require("vm"), p = "public/index.html";
let h = fs.readFileSync(p, "utf8");
fs.writeFileSync(p + ".dbak", h);

const token = "let saldo = 1000000.00;";
let idx = h.indexOf(token);
while (idx !== -1) {
  let blockStart = h.lastIndexOf("(function", idx);
  if (blockStart === -1) blockStart = h.lastIndexOf("function", idx);
  const bodyOpen = h.indexOf("{", idx);
  if (blockStart !== -1 && bodyOpen !== -1) {
    let pos = bodyOpen, depth = 0, blockEnd = -1;
    while (pos < h.length) {
      if (h[pos] === "{") depth += 1;
      else if (h[pos] === "}") {
        depth -= 1;
        if (depth === 0) {
          const tail = h.slice(pos + 1, pos + 30);
          const m = tail.match(/^\s*\}\s*\)\s*\(\s*\)\s*;?/);
          blockEnd = m ? (pos + 1 + m[0].length) : (pos + 1);
          break;
        }
      }
      pos += 1;
    }
    if (blockEnd !== -1) {
      h = h.slice(0, blockStart) + h.slice(blockEnd);
      idx = h.indexOf(token);
      continue;
    }
  }
  const lineStart = h.lastIndexOf("\n", idx);
  const lineEnd = h.indexOf("\n", idx);
  if (lineStart !== -1 && lineEnd !== -1) {
    h = h.slice(0, lineStart) + h.slice(lineEnd);
  }
  idx = h.indexOf(token, lineEnd !== -1 ? lineEnd : idx + token.length);
}

fs.writeFileSync(p, h);
[...h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].forEach((m, i) => {
  new vm.Script(m[1], { filename: "script_" + (i + 1) + ".js" });
  console.log("Script #" + (i + 1) + ": OK");
});
console.log("Selesai bersihkan duplikat deklarasi saldo");
