const fs = require('fs');
const path = require('path');

const indexPath = path.join(__dirname, 'public', 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');

// Backup dulu sebelum ubah
fs.copyFileSync(indexPath, `${indexPath}.menubak.${Date.now()}`);

// Hapus link Phaser 3 Road yang sebelumnya ditempel di bawah
html = html.replace(/\s*<a[^>]*data-game="phaser3-road"[^>]*>.*?<\/a>\s*/gis, '\n');

const menuItemHtml = `<a href="/games/phaser3-road/app/index.html" data-game="phaser3-road" style="display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:10px;background:#111827;color:#f9fafb;text-decoration:none;border:1px solid rgba(255,255,255,0.12);font-size:14px;font-weight:600;margin-top:8px;">🏎️ Phaser 3 Road</a>`;

// Cari container menu yang umum dipakai (drawer / sidebar / nav / dropdown menu)
const menuPatterns = [
  /(<[^>]+(?:id|class)=["'][^"']*(?:menu|drawer|sidebar|nav-list|dropdown)[^"']*["'][^>]*>)/i
];

let inserted = false;
for (const pat of menuPatterns) {
  if (pat.test(html)) {
    html = html.replace(pat, `$1\n${menuItemHtml}`);
    inserted = true;
    break;
  }
}

if (!inserted) {
  console.log('Container menu spesifik tidak otomatis terdeteksi. Menaruh di dekat area atas halaman.');
  html = html.replace(/<body[^>]*>/i, (m) => `${m}\n<div id="elvora-menu-road" style="padding:8px 16px;">${menuItemHtml}</div>`);
}

fs.writeFileSync(indexPath, html, 'utf8');
console.log('Selesai dipindahkan. Inserted into menu container:', inserted);
