const fs = require('fs');
const path = require('path');

const baseDir = __dirname;
const targetGameDir = path.join(srcGameDir, 'app');
const publicIndexPath = path.join(baseDir, 'public', 'index.html');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const item of fs.readdirSync(src)) {
      copyRecursive(path.join(src, item), path.join(dest, item));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

fs.mkdirSync(path.join(targetGameDir, 'assets'), { recursive: true });
copyRecursive(path.join(srcGameDir, 'dist'), targetGameDir);
copyRecursive(path.join(srcGameDir, 'assets'), path.join(targetGameDir, 'assets'));

if (fs.existsSync(publicIndexPath)) {
  const backupPath = `${publicIndexPath}.roadbak.${Date.now()}`;
  fs.copyFileSync(publicIndexPath, backupPath);

  let html = fs.readFileSync(publicIndexPath, 'utf8');

    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `${gameLink}</body>`);
    } else {
      html += gameLink;
    }
    fs.writeFileSync(publicIndexPath, html, 'utf8');
  } else {
  }
} else {
  console.log('public/index.html tidak ditemukan');
}

console.log('Selesai menyalin file game ke:', targetGameDir);
