
/* ELVORA_TOP_GUARD_START */
function __elvoraIsProxy(req) {
  return Boolean(req && req.headers && (req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]));
}
function __elvoraGuardAdmin(req, res, next) {
  const sec = process.env.ADMIN_SECRET;
  const given = req.headers && (req.headers["x-admin-secret"] || (req.query && req.query.admin_secret));
  if (!__elvoraIsProxy(req) || (sec && given === sec)) return next();
  return res.status(403).json({ error: "Akses khusus admin lokal" });
}
/* ELVORA_TOP_GUARD_END */

/* ELVORA_WITHDRAW_SHARED_START */
function __wdReadDb() {
  const fsM = require("fs"), pM = require("path");
  const f = pM.join(__dirname, "data", "elvora-db.json");
  const out = { users: [], loginLogs: [], deposits: [], withdrawals: [] };
  try {
    if (fsM.existsSync(f)) {
      const raw = JSON.parse(fsM.readFileSync(f, "utf8") || "{}");
      if (Array.isArray(raw.users)) out.users = raw.users;
      if (Array.isArray(raw.loginLogs)) out.loginLogs = raw.loginLogs;
      if (Array.isArray(raw.deposits)) out.deposits = raw.deposits;
      if (Array.isArray(raw.withdrawals)) out.withdrawals = raw.withdrawals;
    }
  } catch (_) {}
  return out;
}
function __wdWriteDb(db) {
  const fsM = require("fs"), pM = require("path");
  const f = pM.join(__dirname, "data", "elvora-db.json");
  const cur = __wdReadDb();
  const next = {
    users: Array.isArray(db && db.users) ? db.users : cur.users,
    loginLogs: Array.isArray(db && db.loginLogs) ? db.loginLogs : cur.loginLogs,
    deposits: Array.isArray(db && db.deposits) ? db.deposits : cur.deposits,
    withdrawals: Array.isArray(db && db.withdrawals) ? db.withdrawals : cur.withdrawals
  };
  fsM.mkdirSync(pM.dirname(f), { recursive: true });
  fsM.writeFileSync(f, JSON.stringify(next, null, 2), "utf8");
}
function __wdEsc(v) {
  return String(v == null ? "" : v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function __attachEarlyWdInterceptor(targetApp) {
  if (!targetApp || typeof targetApp.use !== "function" || targetApp.__elvoraEarlyWdHook) return;
  targetApp.__elvoraEarlyWdHook = true;
  targetApp.use((req, res, next) => {
    if (req.method !== "POST") return next();
    if (req.path !== "/api/elvora-withdraw" && req.path !== "/api/elvora-admin/withdraw-action") return next();
    let rawBody = "";
    req.on("data", (chunk) => { rawBody += chunk.toString("utf8"); });
    req.on("end", () => {
      let b = {};
      try { b = rawBody ? JSON.parse(rawBody) : (req.body || {}); } catch (_) { b = req.body || {}; }
      if (req.path === "/api/elvora-withdraw") {
        const amount = Math.floor(Number(b.amount || 0));
        if (!Number.isFinite(amount) || amount < 10000) {
          return res.status(400).json({ ok: false, message: "Minimal penarikan adalah Rp10.000." });
        }
        const db = __wdReadDb();
        const uname = String(b.username || "guest").trim() || "guest";
        const nickname = String(b.nickname || uname).trim() || uname;
        const uLow = uname.toLowerCase();
        const uIdx = db.users.findIndex((u) => {
          const a = String((u && u.username) || "").trim().toLowerCase();
          const bName = String((u && u.nickname) || "").trim().toLowerCase();
          return a === uLow || bName === uLow;
        });
        const uObj = uIdx >= 0 ? db.users[uIdx] : null;
        const danaPhone = String(b.danaPhone || (uObj && (uObj.danaPhone || uObj.contact)) || "").trim();
        if (!danaPhone) {
          return res.status(400).json({ ok: false, message: "Nomor HP / DANA tujuan wajib diisi." });
        }
        const curBal = uObj ? Number(uObj.balance || 0) : 0;
        if (curBal < amount) {
          return res.status(400).json({ ok: false, message: "Saldo tidak mencukupi (Saldo: Rp" + curBal.toLocaleString("id-ID") + ")." });
        }
        if (uObj) {
          if (!uObj.danaPhone) uObj.danaPhone = danaPhone;
          if (!uObj.contact) uObj.contact = danaPhone;
          db.users[uIdx] = uObj;
        }
        const wd = {
          id: "WD-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
          username: uObj ? (uObj.username || uname) : uname,
          nickname: uObj ? (uObj.nickname || nickname) : nickname,
          amount,
          method: String(b.method || "DANA").trim().toUpperCase() || "DANA",
          danaPhone,
          status: "PENDING",
          createdAt: new Date().toISOString()
        };
        db.withdrawals = [wd].concat(Array.isArray(db.withdrawals) ? db.withdrawals : []).slice(0, 200);
        __wdWriteDb(db);
        return res.json({ ok: true, withdrawal: wd, danaPhone });
      }
      if (req.path === "/api/elvora-admin/withdraw-action") {
        const wdId = String(b.id || "").trim();
        const action = String(b.action || "").trim().toUpperCase();
        if (!wdId || !["APPROVE", "REJECT"].includes(action)) {
          return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
        }
        const db = __wdReadDb();
        db.withdrawals = Array.isArray(db.withdrawals) ? db.withdrawals : [];
        const idx = db.withdrawals.findIndex((w) => String(w && w.id) === wdId);
        if (idx < 0) return res.status(404).json({ ok: false, message: "Data penarikan tidak ditemukan." });
        const wd = db.withdrawals[idx];
        if (wd.status !== "PENDING") {
          return res.status(400).json({ ok: false, message: "Penarikan sudah diproses (" + wd.status + ")." });
        }
        if (action === "APPROVE") {
  const uLow = String(wd.username || wd.nickname || "").trim().toLowerCase();
  const uIdx = Array.isArray(db.users) ? db.users.findIndex((u) => {
    const a = String((u && u.username) || "").trim().toLowerCase();
    const bName = String((u && u.nickname) || "").trim().toLowerCase();
    return uLow && (a === uLow || bName === uLow);
  }) : -1;
  if (uIdx >= 0) {
    const curBal = Number(db.users[uIdx].balance || 0);
    const amt = Number(wd.amount || 0);
    if (curBal < amt) {
      return res.status(400).json({ ok: false, message: "Saldo user tidak mencukupi (Saldo: Rp" + curBal.toLocaleString("id-ID") + ")." });
    }
    db.users[uIdx].balance = curBal - amt;
  }
}
wd.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
        wd.processedAt = new Date().toISOString();
        db.withdrawals[idx] = wd;
        __wdWriteDb(db);
        return res.json({ ok: true, withdrawal: wd });
      }
      next();
    });
  });
}
try { if (typeof app !== "undefined") __attachEarlyWdInterceptor(app); } catch (_) {}
try { if (typeof adminApp !== "undefined") __attachEarlyWdInterceptor(adminApp); } catch (_) {}

function __bindWdEndpoints(target) {
  if (!target || typeof target.get !== "function" || typeof target.post !== "function") return;
  target.get("/api/elvora-withdraw", (req, res) => {
    try {
      const db = __wdReadDb();
      const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
      const uIdx = uname && typeof __findUserIndexByName === "function" ? __findUserIndexByName(db.users, uname) : -1;
      const uObj = uIdx >= 0 ? db.users[uIdx] : null;
      const danaPhone = uObj ? String(uObj.danaPhone || uObj.contact || "").trim() : "";
      const list = uname
        ? db.withdrawals.filter((w) => {
            const wu = String((w && w.username) || "").trim().toLowerCase();
            const wn = String((w && w.nickname) || "").trim().toLowerCase();
            return wu === uname || wn === uname;
          })
        : db.withdrawals;
      res.json({ ok: true, danaPhone, withdrawals: list.slice(0, 50) });
    } catch (e) {
      res.status(500).json({ ok: false, message: e.message });
    }
  });
  target.post("/api/elvora-withdraw", require("express").json(), (req, res) => {
    try {
      const b = req.body || {};
      const amount = Math.floor(Number(b.amount || 0));
      if (!Number.isFinite(amount) || amount < 10000) {
        return res.status(400).json({ ok: false, message: "Minimal penarikan adalah Rp10.000." });
      }
      const db = __wdReadDb();
      const uname = String(b.username || "guest").trim() || "guest";
      const nickname = String(b.nickname || uname).trim() || uname;
      const uIdx = typeof __findUserIndexByName === "function" ? __findUserIndexByName(db.users, uname) : -1;
      const uObj = uIdx >= 0 ? db.users[uIdx] : null;
      const danaPhone = String(b.danaPhone || (uObj && (uObj.danaPhone || uObj.contact)) || "").trim();
      if (!danaPhone) {
        return res.status(400).json({ ok: false, message: "Nomor HP / DANA tujuan wajib diisi." });
      }
      if (uObj) {
        if (!uObj.danaPhone) uObj.danaPhone = danaPhone;
        if (!uObj.contact) uObj.contact = danaPhone;
        db.users[uIdx] = uObj;
      }
      const __wdAmt = Math.floor(Number(b.amount || 0));
const __wdBal = uObj ? Number(uObj.balance || 0) : NaN;
if (!uObj || !Number.isFinite(__wdBal) || __wdBal < __wdAmt) {
  return res.status(400).json({ ok: false, message: "Saldo tidak mencukupi (Saldo: Rp" + (Number.isFinite(__wdBal) ? __wdBal : 0).toLocaleString("id-ID") + ")." });
}
const wd = {
        id: "WD-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
        username: uObj ? (uObj.username || uname) : uname,
        nickname: uObj ? (uObj.nickname || nickname) : nickname,
        amount,
        method: String((b && b.method) || "DANA").trim().toUpperCase() || "DANA",
        danaPhone,
        status: "PENDING",
        createdAt: new Date().toISOString()
      };
      db.withdrawals.unshift(wd);
      db.withdrawals = db.withdrawals.slice(0, 200);
      __wdWriteDb(db);
      res.json({ ok: true, withdrawal: wd, danaPhone });
    } catch (e) {
      res.status(500).json({ ok: false, message: e.message });
    }
  });
  target.post("/api/elvora-admin/withdraw-action", require("express").json(), (req, res) => {
    try {
      const b = req.body || {};
      const wdId = String(b.id || "").trim();
      const action = String(b.action || "").trim().toUpperCase();
      if (!wdId || !["APPROVE", "REJECT"].includes(action)) {
        return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
      }
      const db = __wdReadDb();
      const idx = db.withdrawals.findIndex((w) => String(w && w.id) === wdId);
      if (idx < 0) return res.status(404).json({ ok: false, message: "Data penarikan tidak ditemukan." });
      const wd = db.withdrawals[idx];
      if (wd.status !== "PENDING") {
        return res.status(400).json({ ok: false, message: "Penarikan sudah diproses (" + wd.status + ")." });
      }
      wd.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
      wd.processedAt = new Date().toISOString();
      db.withdrawals[idx] = wd;
      __wdWriteDb(db);
      res.json({ ok: true, withdrawal: wd });
    } catch (e) {
      res.status(500).json({ ok: false, message: e.message });
    }
  });
}
function __renderWdSectionHtml() {
  const db = __wdReadDb();
  const list = db.withdrawals || [];
  const pendingCnt = list.filter((w) => w && w.status === "PENDING").length;
  const rows = list.length
    ? list.slice(0, 50).map((w, i) => {
        const st = String((w && w.status) || "PENDING");
        const stCls = st === "APPROVED" ? "on" : (st === "REJECTED" ? "off" : "");
        const idS = __wdEsc((w && w.id) || "");
        const nickS = __wdEsc((w && (w.nickname || w.username)) || "guest");
        const userS = __wdEsc((w && w.username) || "guest");
        const mtdS = __wdEsc(String((w && w.method) || "DANA").toUpperCase());
      const danaS = mtdS + " • " + __wdEsc((w && w.danaPhone) || "-");
        const amtS = "Rp" + Number((w && w.amount) || 0).toLocaleString("id-ID");
        const act = st === "PENDING"
          ? "<button type='button' class='btn-save btn-mini' onclick='elvoraWdAct(\"" + idS + "\",\"APPROVE\")'>Approve</button> <button type='button' class='btn-cancel btn-mini' onclick='elvoraWdAct(\"" + idS + "\",\"REJECT\")'>Reject</button>"
          : "-";
        return "<tr><td>" + (i + 1) + "</td><td><strong>" + idS + "</strong></td><td><strong>" + nickS + "</strong> <span style='opacity:.7;'>(@" + userS + ")</span></td><td><strong>" + amtS + "</strong></td><td><span style='color:#38bdf8;font-weight:700;'>DANA • " + danaS + "</span></td><td><span class='badge " + stCls + "'>" + st + "</span></td><td>" + act + "</td></tr>";
      }).join("")
    : "<tr><td colspan='7'>Belum ada pengajuan penarikan DANA.</td></tr>";
  return "<div id='elvoraWdAdminBox' style='margin-top:24px;padding:18px;border-radius:14px;background:rgba(15,23,42,0.88);border:1px solid rgba(148,163,184,0.22);'>" +
    "<h3 style='margin:0 0 12px;font-size:17px;'>Antrean Penarikan (Pending: " + pendingCnt + ")</h3>" +
    "<div class='table-wrap' style='overflow-x:auto;border-radius:10px;'><table style='width:100%;border-collapse:collapse;'><thead><tr><th>#</th><th>ID Tarik</th><th>User</th><th>Nominal</th><th>Tujuan Transfer</th><th>Status</th><th>Aksi</th></tr></thead><tbody>" + rows + "</tbody></table></div>" +
  "</div>" +
  "<script>async function elvoraWdAct(id,action){try{const r=await fetch(\"/api/elvora-admin/withdraw-action\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({id:id,action:action})});const j=await r.json();if(j&&j.ok){location.reload();}else{alert((j&&j.message)||\"Gagal memproses\");}}catch(e){alert(\"Error koneksi\");}}</script>";
}
const __adminStyleFix = "<style id='elvoraAdminStyleFix'>body{max-width:1200px!important;margin:0 auto!important;padding:18px 14px 44px!important;box-sizing:border-box!important;}h1,h2,h3{margin-top:18px!important;margin-bottom:10px!important;}table th,table td{padding:9px 10px!important;vertical-align:middle!important;}</style>";
function __attachAdminTidy(target) {
  if (!target || typeof target.use !== "function" || target.__elvoraAdminTidyDone) return;
  target.__elvoraAdminTidyDone = true;
  target.use((req, res, next) => {
    if (req.method !== "GET") return next();
    const h = String((req.headers && req.headers.host) || "");
    if (!(req.path === "/" || req.path === "/admin-db" || h.includes("3001"))) return next();
    const sendOrig = res.send.bind(res);
    res.send = function (htmlOut) {
      try {
        if (typeof htmlOut === "string" && htmlOut.includes("</body>")) {
          if (!htmlOut.includes("elvoraAdminStyleFix")) {
            htmlOut = htmlOut.includes("</head>") ? htmlOut.replace("</head>", __adminStyleFix + "\n</head>") : (__adminStyleFix + "\n" + htmlOut);
          }
          if (!htmlOut.includes("elvoraWdAdminBox")) {
            htmlOut = htmlOut.replace("</body>", __renderWdSectionHtml() + "\n</body>");
          }
        }
      } catch (_) {}
      return sendOrig(htmlOut);
    };
    next();
  });
}
try { if (typeof app !== "undefined") { __bindWdEndpoints(app); __attachAdminTidy(app); } } catch (_) {}
try { if (typeof adminApp !== "undefined") { __bindWdEndpoints(adminApp); __attachAdminTidy(adminApp); } } catch (_) {}
/* ELVORA_WITHDRAW_SHARED_END */
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

const { execFileSync } = require('child_process');
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
/* ELVORA_EARLY_CHAT_INTERCEPTOR_START */
(function () {
  var fM = require("fs");
  var pM2 = require("path");
  var chatFile = pM2.join(__dirname, "data", "elvora-live-chat.json");
  var presenceFile = pM2.join(__dirname, "data", "elvora-chat-presence.json");
  function readChatList() {
    try {
      if (fM.existsSync(chatFile)) {
        var j = JSON.parse(fM.readFileSync(chatFile, "utf8") || "[]");
        if (Array.isArray(j)) return j;
        if (j && Array.isArray(j.messages)) return j.messages;
      }
    } catch (_) {}
    return [];
  }
  function writeChatList(list) {
    try {
      var arr = Array.isArray(list) ? list.slice(-300) : [];
      fM.mkdirSync(pM2.dirname(chatFile), { recursive: true });
      fM.writeFileSync(chatFile, JSON.stringify(arr, null, 2), "utf8");
    } catch (e) {
      console.error("[CHAT-FILE-ERR]", e && e.message ? e.message : e);
    }
  }
  function readPresence() {
    try {
      if (fM.existsSync(presenceFile)) {
        var p = JSON.parse(fM.readFileSync(presenceFile, "utf8") || "{}");
        if (p && typeof p === "object") return p;
      }
    } catch (_) {}
    return {};
  }
  function writePresence(p) {
    try {
      fM.mkdirSync(pM2.dirname(presenceFile), { recursive: true });
      fM.writeFileSync(presenceFile, JSON.stringify(p || {}, null, 2), "utf8");
    } catch (_) {}
  }
  function handlePostChat(req, res, bodyObj) {
    try {
      var b = bodyObj || {};
      var usr = String((b && (b.username || b.nickname)) || "Pemain").trim() || "Pemain";
      if (b && b.presenceOnly) {
        var p = readPresence();
        var isLogged = (typeof b.loggedIn === "boolean") ? b.loggedIn : !!b.inSlot;
        p[usr.toLowerCase()] = { username: usr, activeAt: Date.now(), loggedIn: isLogged, inSlot: isLogged };
        writePresence(p);
        return res.status(200).json({ ok: true, presence: p[usr.toLowerCase()] });
      }
      var txt = String((b && (b.message || b.text)) || "").trim();
      if (!txt) return res.status(400).json({ ok: false, message: "Pesan kosong" });
      var snd = String((b && b.sender) || "USER").toUpperCase() === "ADMIN" ? "ADMIN" : "USER";
      var list = readChatList();
      var msg = {
        id: "CHT-" + Date.now() + "-" + Math.floor(Math.random() * 900 + 100),
        sender: snd,
        username: usr,
        text: txt,
        createdAt: new Date().toISOString()
      };
      list.push(msg);
      writeChatList(list);
      if (snd !== "ADMIN") {
        var pr = readPresence();
        pr[usr.toLowerCase()] = { username: usr, activeAt: Date.now(), loggedIn: true, inSlot: true };
        writePresence(pr);
      }
      return res.status(200).json({ ok: true, message: msg });
    } catch (e) {
      console.error("[CHAT-POST-ERR]", e && e.message ? e.message : e);
      return res.status(500).json({ ok: false, message: "Gagal simpan chat" });
    }
  }
  function attachEarlyChat(targetApp, portTag) {
    if (!targetApp || typeof targetApp.use !== "function" || targetApp.__elvoraEarlyChatV7) return;
    targetApp.__elvoraEarlyChatV7 = true;
    targetApp.use(function (req, res, next) {
      var rawUrl = String(req.originalUrl || req.url || "");
      var urlPath = rawUrl.split("?")[0];
      if (urlPath !== "/api/elvora-wd-chat") return next();
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") return res.status(204).end();
      if (req.method === "GET") {
        var chats = readChatList();
        var presence = readPresence();
        var qStr = rawUrl.split("?")[1] || "";
        var params = new URLSearchParams(qStr);
        var uF = String(params.get("username") || "").trim().toLowerCase();
        var list = chats;
        if (uF && uF !== "pemain") {
          list = chats.filter(function (m) {
            if (!m) return false;
            var mu = String(m.username || "").trim().toLowerCase();
            var s = String(m.sender || "USER").toUpperCase();
            return s === "ADMIN" || !mu || mu === uF || mu === "pemain";
          });
        }
        return res.status(200).json({ ok: true, messages: list.slice(-200), presence: presence });
      }
      if (req.method === "POST") {
        if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
          return handlePostChat(req, res, req.body);
        }
        var chunks = [];
        var finished = false;
        function doneBody() {
          if (finished) return;
          finished = true;
          var parsed = {};
          try {
            var raw = Buffer.concat(chunks).toString("utf8");
            parsed = raw ? JSON.parse(raw) : (req.body || {});
          } catch (_) { parsed = req.body || {}; }
          handlePostChat(req, res, parsed);
        }
        req.on("data", function (c) { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))); });
        req.on("end", doneBody);
        req.on("close", function () { if (!req.complete) doneBody(); });
        return;
      }
      return next();
    });
  }
  global.__elvoraAttachEarlyChat = attachEarlyChat;
  try { if (typeof app !== "undefined") attachEarlyChat(app, 3000); } catch (_) {}
  try { if (typeof adminApp !== "undefined") attachEarlyChat(adminApp, 3001); } catch (_) {}
})();
/* ELVORA_EARLY_CHAT_INTERCEPTOR_END */
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b'
];

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemma-3-27b-it'
];

const ONEAI_MODELS = [
  'gpt-4o-mini',
  'deepseek-chat',
  'llama-3.3-70b-versatile'
];


const exhaustedMap = new Map();

const keyHealthMap = new Map();
function recordKeyHealth(key, state, statusCode, message) {
  if (!key) return;
  keyHealthMap.set(key, {
    state,
    statusCode: statusCode || null,
    message: message || '',
    updatedAt: new Date().toISOString()
  });
}
function clearKeyHealth(key) {
  if (!key) return;
  keyHealthMap.delete(key);
  for (const k of Array.from(exhaustedMap.keys())) {
    if (k.startsWith(key + ':')) exhaustedMap.delete(k);
  }
}
function resetAllKeyHealth() {
  keyHealthMap.clear();
  exhaustedMap.clear();
}


function isExhausted(key, model) {
  const exp = exhaustedMap.get(`${key}:${model}`);
  if (!exp) return false;
  if (Date.now() > exp) {
    exhaustedMap.delete(`${key}:${model}`);
    return false;
  }
  return true;
}

function markExhausted(key, model, mins = 10) {
  exhaustedMap.set(`${key}:${model}`, Date.now() + mins * 60 * 1000);
}

app.use(express.json({ limit: '25mb' }));
app.use((req, res, next) => {
  if (/^\/api\/(?:elvora-(?:admin\/|db)|keys$)/.test(req.path)) {
    if (req.method !== "GET" || /^\/api\/elvora-(?:admin\/|db)/.test(req.path)) {
      return __elvoraGuardAdmin(req, res, next);
    }
  }
  return next();
});
/* ELVORA_STRICT_WD_BALANCE_LOCK */
app.use((req, res, next) => {
  if (req.method === "POST" && req.path === "/api/elvora-withdraw") {
    const origJson = res.json.bind(res);
    res.json = function(payload) {
      try {
        const b = req.body || {};
        const reqAmt = Math.floor(Number((payload && payload.withdrawal && payload.withdrawal.amount) || b.amount || 0));
        const uname = String((payload && payload.withdrawal && payload.withdrawal.username) || b.username || "").trim().toLowerCase();
        if (payload && payload.ok === true && reqAmt > 0 && uname) {
          const reader = typeof __readElvoraDbFull === "function" ? __readElvoraDbFull : (typeof __wdReadDb === "function" ? __wdReadDb : null);
          if (reader) {
            const dbNow = reader();
            const usersNow = Array.isArray(dbNow && dbNow.users) ? dbNow.users : [];
            const foundU = usersNow.find((u) => String((u && u.username) || "").trim().toLowerCase() === uname || String((u && u.nickname) || "").trim().toLowerCase() === uname);
            const balNow = foundU ? Number(foundU.balance || 0) : 0;
            if (!foundU || balNow < reqAmt) {
              return res.status(400).json({ ok: false, message: "Saldo tidak mencukupi (Saldo: Rp" + balNow.toLocaleString("id-ID") + ")." });
            }
          }
        }
      } catch (_) {}
      return origJson(payload);
    };
  }
  next();
});
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
if (!fs.existsSync(DB_PATH)) {
  fs.writeFileSync(DB_PATH, JSON.stringify({ workspaces: [], music: [], apiKeys: [] }, null, 2));
}

function readDB() {
  const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  if (!data.workspaces) data.workspaces = [];
  if (!data.music) data.music = [];
  if (!data.apiKeys) data.apiKeys = [];
  return data;
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function getAllApiKeys() {
  const db = readDB();
  const envKeys = `${process.env.GROQ_API_KEY || ''},${process.env.GEMINI_API_KEY || ''}`
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);
  const storedKeys = (db.apiKeys || []).map(k => k.trim()).filter(Boolean);
  const unique = [...new Set([...storedKeys, ...envKeys])];
  return unique;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

function smartTrim(text, maxLen = 6500) {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const head = Math.floor(maxLen * 0.7);
  const tail = maxLen - head;
  return clean.slice(0, head) + '\n...[bagian tengah diringkas]...\n' + clean.slice(-tail);
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractJsonObject(text, marker) {
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  const start = text.indexOf('{', idx);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch (e) {
          return null;
        }
      }
    }
  }
  return null;
}

async function fetchUrlContent(rawUrl) {
  const url = rawUrl.trim();
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8'
  };

  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    const videoId = ytMatch[1];
    let title = `Video YouTube (${videoId})`;
    let author = "";
    let desc = "";
    let tracks = [];

    try {
      const oRes = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, {
        headers,
        signal: AbortSignal.timeout(8000)
      });
      if (oRes.ok) {
        const oData = await oRes.json();
        if (oData && oData.title) title = oData.title;
        if (oData && oData.author_name) author = oData.author_name;
      }
    } catch (_) {}

    try {
      const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
        headers,
        signal: AbortSignal.timeout(15000)
      });
      if (res.ok) {
        const html = await res.text();
        const player = extractJsonObject(html, "ytInitialPlayerResponse");
        if (player?.videoDetails?.title) title = player.videoDetails.title;
        if (player?.videoDetails?.author) author = player.videoDetails.author;
        desc = player?.videoDetails?.shortDescription || "";
        tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      }
    } catch (e) {
      if (!author && title === `Video YouTube (${videoId})`) {
        throw new Error(`Gagal mengakses YouTube (${e && e.message ? e.message : "koneksi terputus/timeout"}).`);
      }
    }

    if (tracks.length > 0) {
      const track = tracks.find(t => t.languageCode === "id")
        || tracks.find(t => t.languageCode && t.languageCode.startsWith("en"))
        || tracks[0];
      try {
        const capRes = await fetch(track.baseUrl, { signal: AbortSignal.timeout(12000) });
        if (capRes.ok) {
          const capXml = await capRes.text();
          const transcript = decodeEntities(capXml.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
          if (transcript.length > 30) {
            return {
              name: `YouTube: ${title}`,
              content: `Judul Video: ${title}${author ? "\nChannel: " + author : ""}\n\nTranskrip Materi:\n${transcript}`
            };
          }
        }
      } catch (_) {}
    }

    if (desc && desc.trim().length > 20) {
      return {
        name: `YouTube (Deskripsi): ${title}`,
        content: `Judul Video: ${title}${author ? "\nChannel: " + author : ""}\n\nDeskripsi Video:\n${desc.trim()}`
      };
    }

    return {
      name: `YouTube (Info): ${title}`,
      content: `Judul Video: ${title}${author ? "\nChannel: " + author : ""}\nLink: https://www.youtube.com/watch?v=${videoId}\n\nCatatan: Video ini tidak menyediakan transkrip otomatis atau deskripsi panjang.`
    };
  }

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Gagal membuka link (Status HTTP ${res.status})`);
  const html = await res.text();

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : url;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(cleaned).replace(/\s+/g, ' ').trim();
  if (text.length < 100) {
    throw new Error('Isi artikel terlalu sedikit atau web memblokir akses otomatis.');
  }

  return {
    name: `Web: ${pageTitle.slice(0, 60)}`,
    content: `Sumber URL: ${url}\nJudul: ${pageTitle}\n\nIsi Materi:\n${text}`
  };
}

function extractFileTextNow(filePath, mimeType) {
  if (!fs.existsSync(filePath)) return '';
  if (mimeType === 'text/plain') {
    return fs.readFileSync(filePath, 'utf8').trim();
  }
  if (mimeType === 'application/pdf') {
    try {
      return execFileSync('pdftotext', [filePath, '-'], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024
      }).trim();
    } catch (e) {
      return '';
    }
  }
  return '';
}

function buildSourceParts(ws, db) {
  const parts = [{ text: 'Materi referensi belajar pengguna:' }];
  const perSourceBudget = Math.max(2500, Math.floor(6500 / Math.max(1, ws.sources.length)));
  let cacheUpdated = false;

  for (const src of ws.sources) {
    if (src.type === 'text') {
      parts.push({ text: `\n--- ${src.name} ---\n${smartTrim(src.content, perSourceBudget)}` });
    } else if (src.type === 'file' && fs.existsSync(src.path)) {
      if (src.mimeType === 'text/plain' || src.mimeType === 'application/pdf') {
        if (typeof src.cachedText !== 'string') {
          src.cachedText = extractFileTextNow(src.path, src.mimeType);
          cacheUpdated = true;
        }
        if (src.cachedText.length > 50) {
          parts.push({ text: `\n--- ${src.name} ---\n${smartTrim(src.cachedText, perSourceBudget)}` });
          continue;
        }
      }
      const b64 = fs.readFileSync(src.path).toString('base64');
      parts.push({ text: `\n--- GAMBAR/SCAN: ${src.name} ---` });
      parts.push({ inlineData: { mimeType: src.mimeType, data: b64 } });
    }
  }

  if (cacheUpdated && db) writeDB(db);
  return parts;
}

async function callGroqSingle(apiKey, model, contents, systemInstruction, maxTokens) {
  const messages = [{ role: 'system', content: systemInstruction }];
  let hasImage = false;

  for (const c of contents) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const contentBlocks = [];
    const textOnly = [];

    for (const p of c.parts || []) {
      if (p.text) {
        textOnly.push(p.text);
        contentBlocks.push({ type: 'text', text: p.text });
      }
      if (p.inlineData) {
        hasImage = true;
        contentBlocks.push({
          type: 'image_url',
          image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
        });
      }
    }

    const msgHasImg = contentBlocks.some(b => b.type === 'image_url');
    if (msgHasImg) {
      messages.push({ role, content: contentBlocks });
    } else if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  const targetModel = hasImage ? 'meta-llama/llama-4-scout-17b-16e-instruct' : model;
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: targetModel,
      messages,
      temperature: 0.35,
      max_tokens: maxTokens
    }),
    signal: AbortSignal.timeout(15000)
  });

  const data = await res.json();
  if (res.ok) {
    return data.choices?.[0]?.message?.content || '';
  }
  const err = new Error(data.error?.message || `Groq HTTP ${res.status}`);
  err.status = res.status;
  throw err;
}

async function callGeminiSingle(apiKey, model, contents, systemInstruction, isJson, maxTokens) {
  const isGemma = model.startsWith('gemma-');
  const finalContents = JSON.parse(JSON.stringify(contents));

  if (isGemma && systemInstruction && finalContents.length > 0) {
    const firstUser = finalContents.find(c => c.role === 'user') || finalContents[0];
    firstUser.parts.unshift({ text: `[Instruksi Sistem: ${systemInstruction}]\n\n` });
  }

  const body = {
    contents: finalContents,
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: maxTokens
    }
  };

  if (!isGemma) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
    if (isJson) {
      body.generationConfig.responseMimeType = 'application/json';
    }
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(16000)
    }
  );

  const data = await res.json();
  if (res.ok) {
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  const err = new Error(data.error?.message || `Gemini HTTP ${res.status}`);
  err.status = res.status;
  throw err;
}

async function callOneAISingle(apiKey, model, contents, systemInstruction, maxTokens) {
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const c of contents) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const textOnly = (c.parts || []).map(p => p.text).filter(Boolean);
    if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  const endpoints = [
    'https://api.onionring.ai/gateway/chat/completions',
    'https://api.onionring.ai/gateway/v1/chat/completions'
  ];

  let lastErr = null;
  for (const url of endpoints) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.35,
        max_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      clearKeyHealth(apiKey);
      return data.choices?.[0]?.message?.content || data.output_text || '';
    }
    const err = new Error(data.error?.message || data.message || `OneAI HTTP ${res.status}`);
    err.status = res.status;
    lastErr = err;
    if (res.status !== 404) throw err;
  }
  throw lastErr || new Error('OneAI endpoint tidak ditemukan');
}

async function callOneAISingle(apiKey, model, contents, systemInstruction, maxTokens) {
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const c of contents) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const textOnly = (c.parts || []).map(p => p.text).filter(Boolean);
    if (textOnly.length > 0) {
      messages.push({ role, content: textOnly.join('\n') });
    }
  }

  const endpoints = [
    'https://api.onionring.ai/gateway/chat/completions',
    'https://api.onionring.ai/gateway/v1/chat/completions'
  ];

  let lastErr = null;
  for (const url of endpoints) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.35,
        max_tokens: maxTokens
      }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return data.choices?.[0]?.message?.content || data.output_text || '';
    }
    const err = new Error(data.error?.message || data.message || `OneAI HTTP ${res.status}`);
    err.status = res.status;
    lastErr = err;
    if (res.status !== 404) throw err;
  }
  throw lastErr || new Error('OneAI endpoint tidak ditemukan');
}

async function callAI(contents, systemInstruction, isJson = false, maxTokens = 1600) {
  const keys = getAllApiKeys();
  if (keys.length === 0) {
    throw new Error('Belum ada API Key! Buka tombol ⚙️ Pengaturan di pojok kanan atas lalu tempel Groq API Key (gsk_...).');
  }

  let lastErr = null;
  let attemptedAny = false;

  for (let kIdx = 0; kIdx < keys.length; kIdx++) {
    const apiKey = keys[kIdx];
    const isOneAI = apiKey.startsWith('gk_');
    const isGroq = apiKey.startsWith('gsk_');
    const providerLabel = isOneAI ? 'OneAI' : (isGroq ? 'Groq' : 'Gemini');
    const modelList = isOneAI ? ONEAI_MODELS : (isGroq ? GROQ_MODELS : GEMINI_MODELS);

    for (const model of modelList) {
      if (isExhausted(apiKey, model)) continue;
      attemptedAny = true;

      const t0 = Date.now();
      try {
        console.log(`[AI] Memakai ${providerLabel} (${model})...`);
        const text = isOneAI
          ? await callOneAISingle(apiKey, model, contents, systemInstruction, maxTokens)
          : (isGroq
            ? await callGroqSingle(apiKey, model, contents, systemInstruction, maxTokens)
            : await callGeminiSingle(apiKey, model, contents, systemInstruction, isJson, maxTokens));

        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`[AI] Sukses pakai ${model} dalam ${sec}s!`);
        if (typeof apiKey === "string" && apiKey) clearKeyHealth(apiKey);
        return text;
      } catch (err) {
        lastErr = err;
        const msg = (err.message || '').toLowerCase();
        const status = err.status || 0;
        console.log(`[AI] Error ${model} (${status}): ${err.message}`);

        if (status === 402 || msg.includes('402') || msg.includes('payment') || msg.includes('insufficient') || msg.includes('credit') || msg.includes('balance')) {
          recordKeyHealth(apiKey, 'quota_exhausted', 402, 'Kuota / saldo API Key habis (HTTP 402)');
          markExhausted(apiKey, model, 30);
          continue;
        }

        if (status === 429 || msg.includes('quota') || msg.includes('rate limit')) {
          recordKeyHealth(apiKey, 'rate_limited', status || 429, err.message || 'Kena limit permintaan (429)');
          continue;
        }

        if (status === 404 || msg.includes('not found') || msg.includes('no longer available')) {
          markExhausted(apiKey, model, 1440);
          continue;
        }

        if (status === 401 || msg.includes('invalid api key') || msg.includes('api key not valid')) {
          break;
        }

        if (status === 503 || status === 500 || err.name === 'TimeoutError' || err.name === 'AbortError' || msg.includes('fetch')) {
          continue;
        }

        throw err;
      }
    }
  }

  if (!attemptedAny) {
    throw new Error('Semua kuota model sedang penuh sementara. Coba lagi sebentar atau tambah API Key baru di Pengaturan.');
  }
  throw lastErr || new Error('Gagal memproses permintaan AI');
}

function parseSafeJSON(raw) {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket !== -1) {
    return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
  }
  const parsed = JSON.parse(cleaned);
  if (Array.isArray(parsed)) return parsed;
  const arr = Object.values(parsed).find(v => Array.isArray(v));
  if (arr) return arr;
  throw new Error('Format soal JSON tidak valid');
}

function parseSafeJSONObject(raw) {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first !== -1 && last !== -1) {
    return JSON.parse(cleaned.slice(first, last + 1));
  }
  return JSON.parse(cleaned);
}

// --- API KEYS MANAGEMENT ---
app.post('/api/key-status/reset', (req, res) => {
  resetAllKeyHealth();
  res.json({ ok: true });
});

app.get('/api/key-status', (req, res) => {
  const keys = getAllApiKeys();
  const list = keys.map(k => {
    const info = keyHealthMap.get(k);
    const provider = k.startsWith('gk_') ? 'OneAI' : (k.startsWith('gsk_') ? 'Groq' : 'Gemini');
    const masked = k.length > 10 ? `${k.slice(0, 6)}...${k.slice(-4)}` : '***';
    return {
      masked,
      provider,
      state: info ? info.state : 'ready',
      statusCode: info ? info.statusCode : null,
      message: info ? info.message : 'Siap dipakai',
      updatedAt: info ? info.updatedAt : null
    };
  });
  const has402 = list.some(item => item.state === 'quota_exhausted');
  const all402 = list.length > 0 && list.every(item => item.state === 'quota_exhausted');
  res.json({
    hasKeys: list.length > 0,
    has402,
    all402,
    keys: list
  });
});

app.get('/api/keys', (req, res) => {
  const keys = getAllApiKeys();
  const db = readDB();
  const storedSet = new Set(db.apiKeys || []);

  res.json(keys.map(k => ({
    masked: k.length > 10 ? `${k.slice(0, 6)}...${k.slice(-4)}` : '***',
    raw: k,
    provider: k.startsWith('gsk_') ? '⚡ Groq (Aktif)' : 'Google Gemini',
    removable: storedSet.has(k)
  })));
});

app.post('/api/keys', (req, res) => {
  const key = (req.body.key || '').trim();
  if (key.length < 15) return res.status(400).json({ error: 'Format API Key tidak valid!' });
  const db = readDB();
  if (!db.apiKeys.includes(key)) {
    db.apiKeys.unshift(key);
    writeDB(db);
  }
  exhaustedMap.clear();
  clearKeyHealth(key);
  res.json({ ok: true });
});

app.delete('/api/keys', (req, res) => {
  const key = (req.body.key || '').trim();
  const db = readDB();
  db.apiKeys = (db.apiKeys || []).filter(k => k !== key);
  writeDB(db);
  exhaustedMap.clear();
  res.json({ ok: true });
});

// --- API WORKSPACES ---
app.get('/api/workspaces', (req, res) => {
  const db = readDB();
  const list = db.workspaces.map(w => ({
    id: w.id,
    title: w.title,
    sourceCount: w.sources.length
  }));
  res.json(list);
});

app.post('/api/workspaces', (req, res) => {
  const db = readDB();
  const newWs = {
    id: 'ws_' + Date.now(),
    title: req.body.title || 'Topik Baru',
    sources: [],
    summary: '',
    chat: [],
    quiz: [],
    flashcards: []
  };
  db.workspaces.push(newWs);
  writeDB(db);
  res.json(newWs);
});

app.get('/api/workspaces/:id', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  res.json(ws);
});

app.delete('/api/workspaces/:id', (req, res) => {
  const db = readDB();
  const idx = db.workspaces.findIndex(w => w.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  for (const src of db.workspaces[idx].sources) {
    if (src.type === 'file' && fs.existsSync(src.path)) {
      fs.unlinkSync(src.path);
    }
  }
  db.workspaces.splice(idx, 1);
  writeDB(db);
  res.json({ ok: true });
});

app.post('/api/workspaces/:id/sources', upload.single('file'), (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  if (req.file) {
    const cachedText = extractFileTextNow(req.file.path, req.file.mimetype);
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: req.file.originalname,
      type: 'file',
      path: req.file.path,
      mimeType: req.file.mimetype,
      cachedText
    });
  } else if (req.body.text) {
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: req.body.name || 'Catatan Teks',
      type: 'text',
      content: req.body.text
    });
  } else {
    return res.status(400).json({ error: 'File atau teks kosong' });
  }

  writeDB(db);
  res.json(ws.sources);
});

app.post('/api/workspaces/:id/import-url', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

    const { url } = req.body;
    if (!url || !url.startsWith('http')) {
      return res.status(400).json({ error: 'Masukkan link URL yang valid (diawali http:// atau https://)' });
    }

    const extracted = await fetchUrlContent(url);
    ws.sources.push({
      id: 'src_' + Date.now(),
      name: extracted.name,
      type: 'text',
      content: extracted.content
    });

    writeDB(db);
    res.json({ sources: ws.sources, importedName: extracted.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/workspaces/:id/sources/:srcId', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

  const idx = ws.sources.findIndex(s => s.id === req.params.srcId);
  if (idx !== -1) {
    const src = ws.sources[idx];
    if (src.type === 'file' && fs.existsSync(src.path)) fs.unlinkSync(src.path);
    ws.sources.splice(idx, 1);
    writeDB(db);
  }
  res.json(ws.sources);
});

app.post('/api/workspaces/:id/summarize', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload minimal 1 materi atau catatan dulu!' });
    }

    const parts = buildSourceParts(ws, db);
    parts.push({
      text: 'Buat rangkuman padat dalam bahasa Indonesia, terstruktur, langsung ke inti materi (poin utama, definisi, rumus penting, dan kesimpulan). Hindari basa-basi.'
    });

    const summary = await callAI(
      [{ role: 'user', parts }],
      'Kamu adalah Volt AI, asisten belajar bahasa Indonesia yang ringkas, tajam, dan bernuansa teknis. Tulis rangkuman padat yang cepat dibaca.',
      false,
      1800
    );

    ws.summary = summary;
    writeDB(db);
    res.json({ summary });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/workspaces/:id/chat', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });

    const { message, imageBase64, imageMime } = req.body;
    const contents = [];

    if (ws.sources.length > 0) {
      contents.push({ role: 'user', parts: buildSourceParts(ws, db) });
      contents.push({ role: 'model', parts: [{ text: 'Siap, materi sudah dipahami.' }] });
    }

    for (const msg of ws.chat.slice(-6)) {
      contents.push({ role: msg.role, parts: [{ text: smartTrim(msg.text, 1200) }] });
    }

    const userParts = [{ text: message || 'Jelaskan dan selesaikan soal pada gambar ini secara ringkas dan jelas dalam bahasa Indonesia.' }];
    if (imageBase64 && imageMime) {
      userParts.push({ inlineData: { mimeType: imageMime, data: imageBase64 } });
    }
    contents.push({ role: 'user', parts: userParts });

    const reply = await callAI(
      contents,
      'Kamu adalah Volt AI, tutor belajar pribadi berbahasa Indonesia yang jelas, langsung ke inti, dan mudah dipahami.',
      false,
      1500
    );

    ws.chat.push({ role: 'user', text: imageBase64 ? `[Foto Soal] ${message}` : message });
    ws.chat.push({ role: 'model', text: reply });
    writeDB(db);

    res.json({ reply, chat: ws.chat });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/workspaces/:id/mindmap', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  ws.mindmap = '';
  writeDB(db);
  res.json({ ok: true, workspace: ws });
});

app.delete('/api/workspaces/:id/summary', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (!ws) return res.status(404).json({ error: 'Topik tidak ditemukan' });
  ws.summary = '';
  writeDB(db);
  res.json({ ok: true, workspace: ws });
});

app.delete('/api/workspaces/:id/chat', (req, res) => {
  const db = readDB();
  const ws = db.workspaces.find(w => w.id === req.params.id);
  if (ws) {
    ws.chat = [];
    writeDB(db);
  }
  res.json({ ok: true });
});

// --- API MODE PENGUJI LISAN ---
app.post('/api/workspaces/:id/oral', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum memulai ujian lisan!' });
    }

    const { action, question, userAnswer, history } = req.body;
    const parts = buildSourceParts(ws, db);

    if (action === 'start') {
      parts.push({
        text: `Kamu adalah dosen penguji ujian lisan (responsi) yang ramah namun tajam.
Berikan sapaan pembuka singkat (1 kalimat) dan 1 pertanyaan lisan inti yang menguji pemahaman konsep dari materi di atas. Gunakan bahasa lisan natural tanpa simbol markdown.
Kembalikan HANYA JSON object valid:
{"greeting":"Sapaan singkat","nextQuestion":"Pertanyaan lisan pertama..."}`
      });

      const raw = await callAI(
        [{ role: 'user', parts }],
        'Dosen penguji lisan bahasa Indonesia. Output strictly valid JSON object only.',
        true,
        700
      );

      const parsed = parseSafeJSONObject(raw);
      return res.json({
        greeting: parsed.greeting || 'Oke, kita mulai simulasi ujian lisannya.',
        nextQuestion: parsed.nextQuestion
      });
    }

    const prevQuestions = (history || []).map((h, i) => `${i + 1}. ${h.question}`).join('\n');
    parts.push({
      text: `Kamu sedang menguji mahasiswa secara lisan berdasarkan materi di atas.
Pertanyaan sebelumnya yang sudah ditanyakan:
${prevQuestions || '-'}

Pertanyaan saat ini: "${question}"
Jawaban mahasiswa: "${userAnswer}"

Tugasmu:
1. Nilai ketepatan jawaban mahasiswa (0 sampai 100).
2. Berikan evaluasi lisan singkat (2-3 kalimat natural tanpa simbol markdown: jelaskan bagian yang sudah benar dan koreksi/lengkapi konsep yang kurang tepat).
3. Ajukan 1 pertanyaan lisan baru dari bagian lain materi yang belum ditanyakan.

Kembalikan HANYA JSON object valid:
{"score":85,"feedback":"Evaluasi singkat...","nextQuestion":"Pertanyaan berikutnya..."}`
    });

    const raw = await callAI(
      [{ role: 'user', parts }],
      'Dosen penguji lisan bahasa Indonesia. Output strictly valid JSON object only.',
      true,
      900
    );

    const parsed = parseSafeJSONObject(raw);
    return res.json({
      score: typeof parsed.score === 'number' ? parsed.score : 75,
      feedback: parsed.feedback || 'Jawaban cukup baik.',
      nextQuestion: parsed.nextQuestion
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/workspaces/:id/quiz', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum membuat kuis!' });
    }

    const count = req.body.count || 5;
    const parts = buildSourceParts(ws, db);
    parts.push({
      text: `Buat ${count} soal pilihan ganda bahasa Indonesia singkat & tajam dari materi di atas. Pertanyaan maksimal 2 kalimat, opsi singkat, pembahasan maksimal 1 kalimat.
Kembalikan HANYA JSON array valid tanpa teks pembuka/penutup:
[{"question":"...","options":["A","B","C","D"],"answerIndex":0,"explanation":"..."}]`
    });

    const raw = await callAI(
      [{ role: 'user', parts }],
      'Pembuat soal ujian berbahasa Indonesia yang cepat dan akurat. Output strictly valid JSON array only.',
      true,
      1400
    );

    const quiz = parseSafeJSON(raw);
    ws.quiz = quiz;
    writeDB(db);
    res.json({ quiz });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/workspaces/:id/flashcards', async (req, res) => {
  try {
    const db = readDB();
    const ws = db.workspaces.find(w => w.id === req.params.id);
    if (!ws || ws.sources.length === 0) {
      return res.status(400).json({ error: 'Upload materi dulu sebelum membuat flashcards!' });
    }

    const parts = buildSourceParts(ws, db);
    parts.push({
      text: `Buat 7 flashcard konsep/rumus/istilah inti bahasa Indonesia dari materi di atas. Singkat dan padat.
Kembalikan HANYA JSON array valid tanpa teks pembuka/penutup:
[{"front":"Istilah/Pertanyaan","back":"Jawaban singkat 1-2 kalimat"}]`
    });

    const raw = await callAI(
      [{ role: 'user', parts }],
      'Spesialis flashcard berbahasa Indonesia. Output strictly valid JSON array only.',
      true,
      1200
    );

    const flashcards = parseSafeJSON(raw);
    ws.flashcards = flashcards;
    writeDB(db);
    res.json({ flashcards });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- API MUSIK PERMANEN ---
app.get('/api/music', (req, res) => {
  const db = readDB();
  res.json(db.music || []);
});

app.post('/api/music', upload.array('files', 20), (req, res) => {
  const db = readDB();
  if (!db.music) db.music = [];

  if (req.files && req.files.length > 0) {
    for (const f of req.files) {
      const cleanName = f.originalname.replace(/\.[^/.]+$/, '');
      db.music.push({
        id: 'mus_' + Date.now() + '_' + Math.round(Math.random() * 1000),
        title: '🎵 ' + cleanName,
        type: 'file',
        url: '/uploads/' + f.filename,
        filePath: f.path
      });
    }
  } else if (req.body.videoId) {
    db.music.push({
      id: 'mus_' + Date.now(),
      title: req.body.title || '▶️ Lagu YouTube (' + req.body.videoId + ')',
      type: 'youtube',
      videoId: req.body.videoId
    });
  }
  writeDB(db);
  res.json(db.music);
});

app.delete('/api/music/:id', (req, res) => {
  const db = readDB();
  if (!db.music) db.music = [];
  const idx = db.music.findIndex(m => m.id === req.params.id);
  if (idx !== -1) {
    const item = db.music[idx];
    if (item.type === 'file' && item.filePath && fs.existsSync(item.filePath)) {
      fs.unlinkSync(item.filePath);
    }
    db.music.splice(idx, 1);
    writeDB(db);
  }
  res.json(db.music);
});


/* ELVORA-MEDIA-DL-START */
{
  const { execFileSync: elvExecFileSync } = require("child_process");
  const elvCrypto = require("crypto");

  const MEDIA_TMP_DIR = path.join(__dirname, "downloads_tmp");
  if (!fs.existsSync(MEDIA_TMP_DIR)) {
    fs.mkdirSync(MEDIA_TMP_DIR, { recursive: true });
  }

  function hasFfmpegInstalled() {
    try {
      elvExecFileSync("ffmpeg", ["-version"], { stdio: "ignore", timeout: 5000 });
      return true;
    } catch (_) {
      return false;
    }
  }

  function isAllowedMediaUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || "").trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === "youtube.com" ||
        host.endsWith(".youtube.com") ||
        host === "youtu.be" ||
        host === "tiktok.com" ||
        host.endsWith(".tiktok.com") ||
        host.endsWith(".tiktokv.com")
      );
    } catch (_) {
      return false;
    }
  }

  function cleanupOldMediaFiles() {
    try {
      const now = Date.now();
      const maxAgeMs = 60 * 60 * 1000;
      const files = fs.readdirSync(MEDIA_TMP_DIR);
      for (const f of files) {
        const full = path.join(MEDIA_TMP_DIR, f);
        const st = fs.statSync(full);
        if (st.isFile() && now - st.mtimeMs > maxAgeMs) {
          fs.unlinkSync(full);
        }
      }
    } catch (_) {}
  }

  app.post("/api/media-download", (req, res) => {
    cleanupOldMediaFiles();
    const url = String((req.body && req.body.url) || "").trim();
    const format = (req.body && req.body.format) === "mp3" ? "mp3" : "mp4";

    if (!isAllowedMediaUrl(url)) {
      return res.status(400).json({
        ok: false,
        error: "Masukkan link YouTube atau TikTok yang valid (http/https)."
      });
    }

    const jobId = "elv_" + Date.now() + "_" + elvCrypto.randomBytes(3).toString("hex");
    const outTemplate = path.join(MEDIA_TMP_DIR, jobId + ".%(ext)s");
    const ffmpegAvailable = hasFfmpegInstalled();

    const args = ["--no-playlist", "--no-warnings", "-o", outTemplate];
    if (format === "mp3") {
      if (ffmpegAvailable) {
        args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
      } else {
        args.push("-f", "bestaudio/best");
      }
    } else {
      if (ffmpegAvailable) {
        args.push("-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best", "--merge-output-format", "mp4");
      } else {
        args.push("-f", "best[ext=mp4]/best");
      }
    }
    args.push(url);

    try {
      elvExecFileSync("yt-dlp", args, {
        timeout: 180000,
        maxBuffer: 10 * 1024 * 1024
      });

      const matches = fs
        .readdirSync(MEDIA_TMP_DIR)
        .filter((f) => f.startsWith(jobId + ".") && !f.endsWith(".part") && !f.endsWith(".ytdl"));

      if (!matches.length) {
        return res.status(500).json({
          ok: false,
          error: "Proses selesai tetapi file keluaran tidak ditemukan."
        });
      }

      const fileName = matches[0];
      return res.json({
        ok: true,
        fileName,
        format,
        ffmpegAvailable,
        downloadUrl: "/api/media-files/" + encodeURIComponent(fileName)
      });
    } catch (err) {
      const stderrText = err && err.stderr ? String(err.stderr).slice(-500) : "";
      return res.status(500).json({
        ok: false,
        error: "Gagal memproses link media." + (stderrText ? " Detail: " + stderrText.trim() : "")
      });
    }
  });

  app.get("/api/media-files/:name", (req, res) => {
    const safeName = path.basename(String(req.params.name || ""));
    if (!/^elv_[a-zA-Z0-9_.-]+$/.test(safeName)) {
      return res.status(400).send("Nama file tidak valid");
    }
    const fullPath = path.join(MEDIA_TMP_DIR, safeName);
    if (!fullPath.startsWith(MEDIA_TMP_DIR + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).send("File tidak ditemukan");
    }
    res.download(fullPath, safeName);
  });

  app.delete("/api/media-files/:name", (req, res) => {
    const safeName = path.basename(String(req.params.name || ""));
    if (!/^elv_[a-zA-Z0-9_.-]+$/.test(safeName)) {
      return res.status(400).json({ ok: false, error: "Nama file tidak valid." });
    }
    const fullPath = path.join(MEDIA_TMP_DIR, safeName);
    if (!fullPath.startsWith(MEDIA_TMP_DIR + path.sep)) {
      return res.status(400).json({ ok: false, error: "Path file tidak valid." });
    }
    try {
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      return res.json({ ok: true, deleted: safeName });
    } catch (err) {
      return res.status(500).json({ ok: false, error: "Gagal menghapus file di server." });
    }
  });
}
/* ELVORA-MEDIA-DL-END */

/* ELVORA-FILE-CONVERTER-START */
const NL = "\n";
const zlib = require("zlib");
const convCrypto = require("crypto");
const { execFileSync: convExecFileSync } = require("child_process");
const CONV_TMP_DIR = path.join(__dirname, "converted_tmp");
if (!fs.existsSync(CONV_TMP_DIR)) fs.mkdirSync(CONV_TMP_DIR, { recursive: true });
const convUpload = multer({ dest: CONV_TMP_DIR, limits: { fileSize: 40 * 1024 * 1024, files: 20 } });
function cleanupConvFiles(files) {
  for (const f of (files || [])) {
    try { if (f && f.path && fs.existsSync(f.path)) fs.unlinkSync(f.path); } catch (_) {}
  }
}
function getJpegDimensions(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
      const h = buf.readUInt16BE(i + 5);
      const w = buf.readUInt16BE(i + 7);
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    i += 2 + len;
  }
  return { width: 800, height: 1100 };
}
function parsePngForPdf(buf) {
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error("Format PNG harus 8-bit RGB/RGBA. Gunakan JPG atau PNG standar.");
  }
  const idatChunks = [];
  let pos = 8;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.slice(pos + 4, pos + 8).toString("ascii");
    if (type === "IDAT") idatChunks.push(buf.slice(pos + 8, pos + 8 + len));
    if (type === "IEND") break;
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const unfilt = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const fType = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[rowStart + x];
      const a = x >= bpp ? unfilt[outStart + x - bpp] : 0;
      const b = y > 0 ? unfilt[outStart - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? unfilt[outStart - stride + x - bpp] : 0;
      let val = cur;
      if (fType === 1) val = (cur + a) & 0xFF;
      else if (fType === 2) val = (cur + b) & 0xFF;
      else if (fType === 3) val = (cur + ((a + b) >> 1)) & 0xFF;
      else if (fType === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        val = (cur + pr) & 0xFF;
      }
      unfilt[outStart + x] = val;
    }
  }
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0, j = 0; i < unfilt.length; i += bpp, j += 3) {
    rgb[j] = unfilt[i];
    rgb[j + 1] = unfilt[i + 1];
    rgb[j + 2] = unfilt[i + 2];
  }
  return { width: w, height: h, data: zlib.deflateSync(rgb), filter: "/FlateDecode" };
}
function buildImagesToPdf(imgBuffers) {
  const pageW = 595.28, pageH = 841.89, margin = 24;
  const maxW = pageW - margin * 2, maxH = pageH - margin * 2;
  const objects = [];
  const addObj = (b) => { objects.push(b); return objects.length; };
  const catalogId = addObj("");
  const pagesId = addObj("");
  const pageIds = [];
  for (const rawBuf of imgBuffers) {
    const isJpg = rawBuf.length > 3 && rawBuf[0] === 0xFF && rawBuf[1] === 0xD8;
    const isPng = rawBuf.length > 8 && rawBuf[0] === 0x89 && rawBuf[1] === 0x50 && rawBuf[2] === 0x4E && rawBuf[3] === 0x47;
    if (!isJpg && !isPng) throw new Error("File harus berupa gambar JPG/JPEG atau PNG.");
    let dim, streamData, filterName;
    if (isJpg) {
      dim = getJpegDimensions(rawBuf);
      streamData = rawBuf;
      filterName = "/DCTDecode";
    } else {
      const parsed = parsePngForPdf(rawBuf);
      dim = { width: parsed.width, height: parsed.height };
      streamData = parsed.data;
      filterName = parsed.filter;
    }
    const scale = Math.min(maxW / dim.width, maxH / dim.height, 1);
    const drawW = (dim.width * scale).toFixed(2);
    const drawH = (dim.height * scale).toFixed(2);
    const posX = ((pageW - parseFloat(drawW)) / 2).toFixed(2);
    const posY = ((pageH - parseFloat(drawH)) / 2).toFixed(2);
    const imgId = addObj(null);
    const contentStream = "q " + drawW + " 0 0 " + drawH + " " + posX + " " + posY + " cm /Im0 Do Q" + NL;
    const contentId = addObj(null);
    const pageId = addObj(null);
    pageIds.push(pageId);
    const imgHdr = Buffer.from(imgId + " 0 obj" + NL + "<< /Type /XObject /Subtype /Image /Width " + dim.width + " /Height " + dim.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter " + filterName + " /Length " + streamData.length + " >>" + NL + "stream" + NL, "latin1");
    const imgFtr = Buffer.from(NL + "endstream" + NL + "endobj" + NL, "latin1");
    objects[imgId - 1] = Buffer.concat([imgHdr, streamData, imgFtr]);
    objects[contentId - 1] = Buffer.from(contentId + " 0 obj" + NL + "<< /Length " + Buffer.byteLength(contentStream, "latin1") + " >>" + NL + "stream" + NL + contentStream + "endstream" + NL + "endobj" + NL, "latin1");
    objects[pageId - 1] = Buffer.from(pageId + " 0 obj" + NL + "<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + pageW + " " + pageH + "] /Resources << /XObject << /Im0 " + imgId + " 0 R >> >> /Contents " + contentId + " 0 R >>" + NL + "endobj" + NL, "latin1");
  }
  objects[pagesId - 1] = Buffer.from(pagesId + " 0 obj" + NL + "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>" + NL + "endobj" + NL, "latin1");
  objects[catalogId - 1] = Buffer.from(catalogId + " 0 obj" + NL + "<< /Type /Catalog /Pages " + pagesId + " 0 R >>" + NL + "endobj" + NL, "latin1");
  let pdf = Buffer.from("%PDF-1.4" + NL, "latin1");
  const offsets = [0];
  for (const objBuf of objects) { offsets.push(pdf.length); pdf = Buffer.concat([pdf, objBuf]); }
  const xrefPos = pdf.length;
  let xref = "xref" + NL + "0 " + (objects.length + 1) + NL + "0000000000 65535 f " + NL;
  for (let i = 1; i <= objects.length; i++) xref += String(offsets[i]).padStart(10, "0") + " 00000 n " + NL;
  const trailer = "trailer" + NL + "<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>" + NL + "startxref" + NL + xrefPos + NL + "%%EOF" + NL;
  return Buffer.concat([pdf, Buffer.from(xref + trailer, "latin1")]);
}
function escapePdfText(s) {
  return String(s || "").replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function buildTextToPdf(rawText) {
  const lines = String(rawText || "").replace(/\r\n/g, NL).split(NL);
  const wrapped = [];
  for (const line of lines) {
    const clean = line.trimEnd();
    if (!clean) { wrapped.push(""); continue; }
    for (let i = 0; i < clean.length; i += 82) wrapped.push(clean.slice(i, i + 82));
  }
  const pages = [];
  for (let i = 0; i < Math.max(1, wrapped.length); i += 44) pages.push(wrapped.slice(i, i + 44));
  const objects = [];
  const addObj = (b) => { objects.push(Buffer.from(b, "latin1")); return objects.length; };
  const catalogId = addObj("");
  const pagesId = addObj("");
  const fontId = addObj("3 0 obj" + NL + "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>" + NL + "endobj" + NL);
  const pageIds = [];
  for (const pLines of pages) {
    let ops = "BT" + NL + "/F1 11 Tf" + NL + "48 790 Td" + NL + "15 TL" + NL;
    pLines.forEach((ln, idx) => { ops += (idx === 0 ? "" : "T* ") + "(" + escapePdfText(ln) + ") Tj" + NL; });
    ops += "ET" + NL;
    const cId = addObj((objects.length + 1) + " 0 obj" + NL + "<< /Length " + Buffer.byteLength(ops, "latin1") + " >>" + NL + "stream" + NL + ops + "endstream" + NL + "endobj" + NL);
    const pId = addObj((objects.length + 1) + " 0 obj" + NL + "<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 " + fontId + " 0 R >> >> /Contents " + cId + " 0 R >>" + NL + "endobj" + NL);
    pageIds.push(pId);
  }
  objects[pagesId - 1] = Buffer.from(pagesId + " 0 obj" + NL + "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>" + NL + "endobj" + NL, "latin1");
  objects[catalogId - 1] = Buffer.from(catalogId + " 0 obj" + NL + "<< /Type /Catalog /Pages " + pagesId + " 0 R >>" + NL + "endobj" + NL, "latin1");
  let pdf = Buffer.from("%PDF-1.4" + NL, "latin1");
  const offsets = [0];
  for (const b of objects) { offsets.push(pdf.length); pdf = Buffer.concat([pdf, b]); }
  const xrefPos = pdf.length;
  let xref = "xref" + NL + "0 " + (objects.length + 1) + NL + "0000000000 65535 f " + NL;
  for (let i = 1; i <= objects.length; i++) xref += String(offsets[i]).padStart(10, "0") + " 00000 n " + NL;
  const trailer = "trailer" + NL + "<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>" + NL + "startxref" + NL + xrefPos + NL + "%%EOF" + NL;
  return Buffer.concat([pdf, Buffer.from(xref + trailer, "latin1")]);
}
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32Buf(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function buildZipBuffer(entries) {
  const localParts = [], centralParts = []; let offset = 0;
  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, "utf8"), dataBuf = item.data, crc = crc32Buf(dataBuf);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt32LE(crc, 14); loc.writeUInt32LE(dataBuf.length, 18); loc.writeUInt32LE(dataBuf.length, 22); loc.writeUInt16LE(nameBuf.length, 26);
    localParts.push(loc, nameBuf, dataBuf);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(dataBuf.length, 20); cen.writeUInt32LE(dataBuf.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    centralParts.push(cen, nameBuf);
    offset += loc.length + nameBuf.length + dataBuf.length;
  }
  const centralBuf = Buffer.concat(centralParts), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(centralBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}
function parseSimpleCsv(csvText) {
  const rows = []; let row = [], cell = "", inQuotes = false;
  const str = String(csvText || "").replace(/\r\n/g, NL);
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuotes) { if (ch === "\"" && str[i + 1] === "\"") { cell += "\""; i++; } else if (ch === "\"") { inQuotes = false; } else { cell += ch; } }
    else { if (ch === "\"") { inQuotes = true; } else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === NL) { row.push(cell); rows.push(row); row = []; cell = ""; } else { cell += ch; } }
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((c) => String(c).trim() !== ""));
  if (!nonEmpty.length) return [];
  const headers = nonEmpty[0].map((h, idx) => String(h || "col_" + (idx + 1)).trim());
  return nonEmpty.slice(1).map((r) => { const obj = {}; headers.forEach((h, idx) => { obj[h] = r[idx] !== undefined ? r[idx] : ""; }); return obj; });
}
function jsonToCsv(jsonText) {
  const parsed = JSON.parse(String(jsonText || "[]"));
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  if (!arr.length) return "";
  const keys = Array.from(new Set(arr.flatMap((x) => (x && typeof x === "object" ? Object.keys(x) : ["value"]))));
  const esc = (v) => { const str = v === null || v === undefined ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v)); return /[",\n]/.test(str) ? "\"" + str.replace(/"/g, "\"\"") + "\"" : str; };
  return [keys.map(esc).join(","), ...arr.map((item) => keys.map((k) => esc(item && typeof item === "object" ? item[k] : item)).join(","))].join(NL);
}
function cleanupOldConvertedFiles() {
  try {
    const now = Date.now();
    const maxAgeMs = 60 * 60 * 1000;
    for (const f of fs.readdirSync(CONV_TMP_DIR)) {
      const full = path.join(CONV_TMP_DIR, f);
      const st = fs.statSync(full);
      if (st.isFile() && now - st.mtimeMs > maxAgeMs) fs.unlinkSync(full);
    }
  } catch (_) {}
}
app.post("/api/file-convert", convUpload.array("files", 20), (req, res) => {
  cleanupOldConvertedFiles();
  const uploaded = req.files || [];
  const mode = String((req.body && req.body.mode) || "jpg-to-pdf").trim();
  const textInput = String((req.body && req.body.textInput) || "");
  try {
    if (!uploaded.length && !textInput.trim()) return res.status(400).json({ ok: false, error: "Pilih file atau masukkan teks terlebih dahulu." });
    const jobId = "conv_" + Date.now() + "_" + convCrypto.randomBytes(3).toString("hex");
    let outName = "", outBuf = null;
    if (mode === "jpg-to-pdf") {
      if (!uploaded.length) return res.status(400).json({ ok: false, error: "Upload minimal 1 file JPG/JPEG/PNG." });
      outBuf = buildImagesToPdf(uploaded.map((f) => fs.readFileSync(f.path)));
      outName = jobId + ".pdf";
    } else if (mode === "pdf-to-jpg") {
      const pdfFile = uploaded[0];
      if (!pdfFile) return res.status(400).json({ ok: false, error: "Upload file PDF terlebih dahulu." });
      const prefix = path.join(CONV_TMP_DIR, jobId + "_page");
      convExecFileSync("pdftoppm", ["-jpeg", "-r", "150", pdfFile.path, prefix], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
      const pages = fs.readdirSync(CONV_TMP_DIR).filter((f) => f.startsWith(jobId + "_page") && f.endsWith(".jpg")).sort();
      if (!pages.length) return res.status(500).json({ ok: false, error: "Gagal merender halaman PDF ke JPG." });
      const entries = pages.map((pName, idx) => { const pBuf = fs.readFileSync(path.join(CONV_TMP_DIR, pName)); try { fs.unlinkSync(path.join(CONV_TMP_DIR, pName)); } catch (_) {} return { name: "halaman_" + (idx + 1) + ".jpg", data: pBuf }; });
      outBuf = buildZipBuffer(entries);
      outName = jobId + "_pages.zip";
    } else if (mode === "txt-to-pdf") {
      const content = uploaded[0] ? fs.readFileSync(uploaded[0].path, "utf8") : textInput;
      outBuf = buildTextToPdf(content);
      outName = jobId + ".pdf";
    } else if (mode === "json-to-csv") {
      const content = uploaded[0] ? fs.readFileSync(uploaded[0].path, "utf8") : textInput;
      outBuf = Buffer.from(jsonToCsv(content), "utf8");
      outName = jobId + ".csv";
    } else if (mode === "csv-to-json") {
      const content = uploaded[0] ? fs.readFileSync(uploaded[0].path, "utf8") : textInput;
      outBuf = Buffer.from(JSON.stringify(parseSimpleCsv(content), null, 2), "utf8");
      outName = jobId + ".json";
    } else {
      return res.status(400).json({ ok: false, error: "Mode konversi tidak dikenali." });
    }
    fs.writeFileSync(path.join(CONV_TMP_DIR, outName), outBuf);
    cleanupConvFiles(uploaded);
    return res.json({ ok: true, fileName: outName, sizeBytes: outBuf.length, downloadUrl: "/api/converted-files/" + encodeURIComponent(outName) });
  } catch (err) {
    cleanupConvFiles(uploaded);
    return res.status(400).json({ ok: false, error: "Gagal mengonversi file: " + (err && err.message ? err.message : "kesalahan proses") });
  }
});
app.get("/api/converted-files/:name", (req, res) => {
  const safeName = path.basename(String(req.params.name || ""));
  if (!/^conv_[a-zA-Z0-9_.-]+$/.test(safeName)) return res.status(400).send("Nama file tidak valid");
  const fullPath = path.join(CONV_TMP_DIR, safeName);
  if (!fullPath.startsWith(CONV_TMP_DIR + path.sep) || !fs.existsSync(fullPath)) return res.status(404).send("File tidak ditemukan");
  res.download(fullPath, safeName);
});
app.delete("/api/converted-files/:name", (req, res) => {
  const safeName = path.basename(String(req.params.name || ""));
  if (!/^conv_[a-zA-Z0-9_.-]+$/.test(safeName)) return res.status(400).json({ ok: false, error: "Nama file tidak valid." });
  const fullPath = path.join(CONV_TMP_DIR, safeName);
  if (!fullPath.startsWith(CONV_TMP_DIR + path.sep)) return res.status(400).json({ ok: false, error: "Path file tidak valid." });
  try { if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath); return res.json({ ok: true, deleted: safeName }); } catch (_) { return res.status(500).json({ ok: false, error: "Gagal menghapus file hasil konversi." }); }
});
/* ELVORA-FILE-CONVERTER-END */

app.use(require("express").json());
const __elvoraUsersFile = require("path").join(__dirname, "public", "elvora-users.json");
function __readElvoraUsersSafe() {
  try {
    if (!fs.existsSync(__elvoraUsersFile)) return [];
    const raw = JSON.parse(fs.readFileSync(__elvoraUsersFile, "utf8") || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (_) { return []; }
}
function __writeElvoraUsersSafe(list) {
  try {
    fs.writeFileSync(__elvoraUsersFile, JSON.stringify(Array.isArray(list) ? list : [], null, 2), "utf8");
  } catch (_) {}
}
app.get("/api/elvora-users", (req, res) => {
  res.json({ ok: true, users: __readElvoraUsersSafe() });
});
app.post("/api/elvora-users", (req, res) => {
  const users = Array.isArray(req.body && req.body.users) ? req.body.users : [];
  __writeElvoraUsersSafe(users);
  res.json({ ok: true, count: users.length });
});


const __elvoraDbFile = require("path").join(__dirname, "data", "elvora-db.json");
fs.mkdirSync(require("path").dirname(__elvoraDbFile), { recursive: true });
function __readElvoraDb() {
  try {
    if (!fs.existsSync(__elvoraDbFile)) return { users: [], loginLogs: [] };
    const parsed = JSON.parse(fs.readFileSync(__elvoraDbFile, "utf8") || "{}");
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      loginLogs: Array.isArray(parsed.loginLogs) ? parsed.loginLogs : []
    };
  } catch (_) {
    return { users: [], loginLogs: [] };
  }
}
function __writeElvoraDb(db) {
  let prevDeposits = [];
  let prevWithdrawals = [];
  try {
    if (fs.existsSync(__elvoraDbFile)) {
      const cur = JSON.parse(fs.readFileSync(__elvoraDbFile, "utf8") || "{}");
      if (Array.isArray(cur.deposits)) prevDeposits = cur.deposits;
      if (Array.isArray(cur.withdrawals)) prevWithdrawals = cur.withdrawals;
    }
  } catch (_) {}
  const finalDeposits = Array.isArray(db && db.deposits) ? db.deposits : prevDeposits;
  const finalWithdrawals = Array.isArray(db && db.withdrawals) ? db.withdrawals : prevWithdrawals;
  fs.mkdirSync(path.dirname(__elvoraDbFile), { recursive: true });
  fs.writeFileSync(__elvoraDbFile, JSON.stringify({
    users: Array.isArray(db && db.users) ? db.users : [],
    loginLogs: Array.isArray(db && db.loginLogs) ? db.loginLogs : [],
    deposits: finalDeposits,
    withdrawals: finalWithdrawals
  }, null, 2), "utf8");
}
// __elvoraSyncBalanceEndpoint
app.post("/api/elvora-sync-balance", (req, res) => {
  try {
    const body = (req && req.body && typeof req.body === "object") ? req.body : {};
    const username = String(body.username || "").trim();
    const rawBal = Number(body.balance);
    if (!Number.isFinite(rawBal) || rawBal < 0) {
      return res.status(400).json({ ok: false, message: "Saldo tidak valid" });
    }
    const cleanBal = Math.max(0, Math.round(rawBal));
    const dbPath = path.join(__dirname, "data", "elvora-db.json");
    let raw = {};
    if (fs.existsSync(dbPath)) {
      raw = JSON.parse(fs.readFileSync(dbPath, "utf8") || "{}");
    }
    const targetObj = (raw && raw.db && typeof raw.db === "object") ? raw.db : raw;
    if (!Array.isArray(targetObj.users)) targetObj.users = [];

    let updated = false;
    const low = username.toLowerCase();
    for (let i = 0; i < targetObj.users.length; i++) {
      const u = targetObj.users[i];
      if (!u) continue;
      const uName = String(u.username || "").trim().toLowerCase();
      const uNick = String(u.nickname || "").trim().toLowerCase();
      if ((low && (uName === low || uNick === low)) || (!low && i === 0)) {
        u.balance = cleanBal;
        if ("saldo" in u) u.saldo = cleanBal;
        if (body.currentGame) u.currentGame = String(body.currentGame);
        u.lastSeenAt = new Date().toISOString();
        updated = true;
      }
    }

    if (updated) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      fs.writeFileSync(dbPath, JSON.stringify(raw, null, 2), "utf8");
    }
    return res.json({ ok: true, balance: cleanBal, updated: updated });
  } catch (e) {
    return res.status(500).json({ ok: false, message: e && e.message ? e.message : "Gagal sync saldo" });
  }
});
// __elvoraSyncBalanceEndpointEnd

app.get("/api/elvora-db", (req, res) => {
  const baseDb = __readElvoraDb();
  let deps = [];
  try {
    if (typeof __readElvoraDbFull === "function") {
      const full = __readElvoraDbFull();
      if (full && Array.isArray(full.deposits)) deps = full.deposits;
    }
    if (!deps.length) {
      const rawTxt = fs.readFileSync(path.join(__dirname, "data", "elvora-db.json"), "utf8");
      const parsed = JSON.parse(rawTxt);
      const src = (parsed && parsed.db && typeof parsed.db === "object") ? parsed.db : parsed;
      if (src && Array.isArray(src.deposits)) deps = src.deposits;
    }
  } catch (_) {}
  res.json({ ok: true, db: Object.assign({}, baseDb, { deposits: deps }) });
});
app.post("/api/elvora-login", (req, res) => {
  const payload = (req.body && req.body.user) ? req.body.user : req.body;
  if (!payload || !payload.username) {
    return res.status(400).json({ ok: false, message: "Username wajib ada" });
  }
  const db = __readElvoraDb();
  const uname = String(payload.username).trim();
  const lower = uname.toLowerCase();
  const nowIso = new Date().toISOString();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === lower);
  let savedUser;
  if (idx >= 0) {
    const prev = db.users[idx];
    savedUser = Object.assign({}, prev, payload, {
      username: prev.username || uname,
      loginCount: Number(prev.loginCount || 0) + 1,
      lastLoginAt: nowIso,
      isOnline: true,
      lastSeenAt: nowIso
    });
    db.users[idx] = savedUser;
  } else {
    savedUser = Object.assign({}, payload, {
      username: uname,
      loginCount: 1,
      lastLoginAt: nowIso,
      isOnline: true,
      lastSeenAt: nowIso
    });
    db.users.push(savedUser);
  }
  db.loginLogs.unshift({
    id: savedUser.id || ("ELV-" + Math.floor(10000 + Math.random() * 90000)),
    username: savedUser.username,
    nickname: savedUser.nickname || savedUser.username,
    avatar: savedUser.avatar || "👑",
    loginAt: nowIso
  });
  db.loginLogs = db.loginLogs.slice(0, 100);
  __writeElvoraDb(db);
  res.json({ ok: true, user: savedUser, totalUsers: db.users.length, totalLogs: db.loginLogs.length });
});


/* ELVORA_ADMIN_PRESENCE_START */
function __isUserOnline(u) {
  if (!u || !u.lastSeenAt) return false;
  const diff = Date.now() - Date.parse(u.lastSeenAt);
  return !Number.isNaN(diff) && diff >= 0 && diff <= 25000;
}

app.post("/api/elvora-presence", (req, res) => {
  const b = req.body || {};
  const uname = String(b.username || "").trim();
  if (!uname) return res.status(400).json({ ok: false, message: "username kosong" });
  const lower = uname.toLowerCase();
  const db = __readElvoraDb();
  const nowIso = new Date().toISOString();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === lower);
  const nextGame = typeof b.currentGame === "string" ? b.currentGame.trim() : "";
  if (idx >= 0) {
    const prev = db.users[idx];
    db.users[idx] = Object.assign({}, prev, {
      username: prev.username || uname,
      nickname: b.nickname || prev.nickname || prev.username || uname,
      avatar: b.avatar || prev.avatar || "👑",
      lastSeenAt: nowIso,
      isOnline: true,
      isOnline: true,
      currentGame: b.clearGame ? "" : (nextGame !== "" ? nextGame : (prev.currentGame || ""))
    });
  } else {
    db.users.push({
      username: uname,
      nickname: b.nickname || uname,
      avatar: b.avatar || "👑",
      password: "",
      contact: "",
      loginCount: 0,
      lastLoginAt: "",
      lastSeenAt: nowIso,
      isOnline: true,
      isOnline: true,
      currentGame: b.clearGame ? "" : nextGame
    });
  }
  __writeElvoraDb(db);
  res.json({ ok: true, nowIso });
});

app.post("/api/elvora-admin/update-user", (req, res) => {
  const d = req.body || {};
  const targetLower = String(d.originalUsername || d.username || "").trim().toLowerCase();
  if (!targetLower) return res.status(400).json({ ok: false, message: "Username target wajib diisi" });
  const db = __readElvoraDb();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === targetLower);
  if (idx < 0) return res.status(404).json({ ok: false, message: "User tidak ditemukan" });

  const prev = db.users[idx];
  const updated = Object.assign({}, prev, {
    username: d.username !== undefined ? String(d.username).trim() : prev.username,
    nickname: d.nickname !== undefined ? String(d.nickname).trim() : prev.nickname,
    contact: d.contact !== undefined ? String(d.contact).trim() : prev.contact,
    password: d.password !== undefined ? String(d.password) : (prev.password || "")
  });
  db.users[idx] = updated;
  __writeElvoraDb(db);
  __writeElvoraUsersSafe(db.users);
  res.json({ ok: true, user: updated });
});


/* ELVORA_DEPOSIT_FEATURE_START */
function __readElvoraDbFull() {
  const base = __readElvoraDb();
  try {
    const raw = JSON.parse(fs.readFileSync(__elvoraDbFile, "utf8") || "{}");
    return {
      users: Array.isArray(raw.users) ? raw.users : base.users,
      loginLogs: Array.isArray(raw.loginLogs) ? raw.loginLogs : base.loginLogs,
      deposits: Array.isArray(raw.deposits) ? raw.deposits : [], withdrawals: Array.isArray(raw.withdrawals) ? raw.withdrawals : []
    };
  } catch (_) {
    return { users: base.users, loginLogs: base.loginLogs, deposits: [] };
  }
}

function __writeElvoraDbFull(db) {
  if (db && !Array.isArray(db.withdrawals)) { try { const cur = __readElvoraDbFull(); db.withdrawals = Array.isArray(cur && cur.withdrawals) ? cur.withdrawals : []; } catch (_) { db.withdrawals = []; } }
  if (db && !Array.isArray(db.withdrawals)) { try { const cur = __readElvoraDbFull(); db.withdrawals = Array.isArray(cur && cur.withdrawals) ? cur.withdrawals : []; } catch (_) { db.withdrawals = []; } }
  try {
    fs.writeFileSync(__elvoraDbFile, JSON.stringify({
      users: Array.isArray(db.users) ? db.users : [],
      loginLogs: Array.isArray(db.loginLogs) ? db.loginLogs : [],
      deposits: Array.isArray(db.deposits) ? db.deposits : [], withdrawals: Array.isArray(db.withdrawals) ? db.withdrawals : []
    }, null, 2), "utf8");
  } catch (_) {}
}

function __findUserIndexByName(users, uname) {
  const target = String(uname || "").trim().toLowerCase();
  if (!target) return -1;
  return users.findIndex((u) => {
    const a = String((u && u.username) || "").trim().toLowerCase();
    const b = String((u && u.nickname) || "").trim().toLowerCase();
    return a === target || b === target;
  });
}

app.get("/api/elvora-deposit", (req, res) => {
  const db = __readElvoraDbFull();
  const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
  const idx = uname ? __findUserIndexByName(db.users, uname) : -1;
  const userObj = idx >= 0 ? db.users[idx] : null;
  const balance = userObj ? Number(userObj.balance || 0) : 0;
  const deposits = uname
    ? db.deposits.filter((d) => String(d.username || "").trim().toLowerCase() === uname)
    : db.deposits;
  res.json({ ok: true, balance, deposits: deposits.slice(0, 50) });
});

app.post("/api/elvora-deposit", (req, res) => {
  const b = req.body || {};
  const amount = Math.floor(Number(b.amount || 0));
  if (!Number.isFinite(amount) || amount < 10000) {
    return res.status(400).json({ ok: false, message: "Minimal deposit adalah Rp10.000." });
  }
  const db = __readElvoraDbFull();
  const uname = String(b.username || "guest").trim() || "guest";
  const nickname = String(b.nickname || uname).trim() || uname;
  let idx = __findUserIndexByName(db.users, uname);
  if (idx < 0 && uname !== "guest") {
    db.users.push({
      username: uname,
      nickname,
      avatar: "👑",
      balance: 0,
      loginCount: 0,
      lastLoginAt: "",
      lastSeenAt: "",
      isOnline: false,
      currentGame: ""
    });
    idx = db.users.length - 1;
  }
  const dep = {
    id: "DEP-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
    username: idx >= 0 ? (db.users[idx].username || uname) : uname,
    nickname: idx >= 0 ? (db.users[idx].nickname || nickname) : nickname,
    amount,
    method: "QRIS",
    qrisUrl: "/qris.jpg",
    status: "PENDING",
    createdAt: new Date().toISOString()
  };
  db.deposits.unshift(dep);
  db.deposits = db.deposits.slice(0, 200);
  __writeElvoraDbFull(db);
  const balance = idx >= 0 ? Number(db.users[idx].balance || 0) : 0;
  res.json({ ok: true, deposit: dep, balance });
});

/* ELVORA_VIP_LEVEL_HELPER_V1 */
const ELVORA_VIP_THRESHOLDS = [
  0,        // VIP 1 (Perunggu VIP)
  10000,    // VIP 2
  25000,    // VIP 3
  50000,    // VIP 4
  100000,   // VIP 5
  200000,   // VIP 6
  350000,   // VIP 7 (Perak VIP)
  500000,   // VIP 8
  750000,   // VIP 9
  1000000,  // VIP 10
  1500000,  // VIP 11
  2000000,  // VIP 12
  3000000,  // VIP 13 (Emas VIP)
  4500000,  // VIP 14
  6500000,  // VIP 15
  9000000,  // VIP 16
  12500000, // VIP 17
  17000000  // VIP 18
];
function computeVipFromTotal(totalRp) {
  const amt = Math.max(0, Math.floor(Number(totalRp || 0)));
  let lvl = 1;
  for (let i = 0; i < ELVORA_VIP_THRESHOLDS.length; i++) {
    if (amt >= ELVORA_VIP_THRESHOLDS[i]) lvl = i + 1;
  }
  const tier = lvl <= 6 ? "Perunggu VIP" : (lvl <= 12 ? "Perak VIP" : "Emas VIP");
  return { level: lvl, tier, totalTopup: amt };
}
function syncUserVipState(db, userObj) {
  if (!userObj) return;
  const uName = String(userObj.username || "").trim().toLowerCase();
  const nName = String(userObj.nickname || "").trim().toLowerCase();
  const deps = Array.isArray(db && db.deposits) ? db.deposits : [];
  const approvedSum = deps.reduce((acc, d) => {
    if (!d || String(d.status || "").toUpperCase() !== "APPROVED") return acc;
    const who = String(d.username || d.nickname || "").trim().toLowerCase();
    if (!who) return acc;
    if ((uName && who === uName) || (nName && who === nName)) {
      return acc + Math.max(0, Math.floor(Number(d.amount || 0)));
    }
    return acc;
  }, 0);
  const adj = Math.max(0, Math.floor(Number(userObj.vipAdjustment || 0)));
  const totalTopup = approvedSum + adj;
  const info = computeVipFromTotal(totalTopup);
  userObj.vipDepositTotal = info.totalTopup;
  userObj.vipLevel = info.level;
  userObj.vipTier = info.tier;
}
app.post("/api/elvora-admin/deposit-action", (req, res) => {
  const b = req.body || {};
  const depId = String(b.id || "").trim();
  const action = String(b.action || "").trim().toUpperCase();
  if (!depId || !["APPROVE", "REJECT"].includes(action)) {
    return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
  }
  const db = __readElvoraDbFull();
  const dIdx = db.deposits.findIndex((d) => String(d.id) === depId);
  if (dIdx < 0) return res.status(404).json({ ok: false, message: "Data deposit tidak ditemukan." });
  const dep = db.deposits[dIdx];
  if (dep.status !== "PENDING") {
    return res.status(400).json({ ok: false, message: "Deposit sudah diproses (" + dep.status + ")." });
  }
  if (action === "APPROVE") {
    const uIdx = __findUserIndexByName(db.users, dep.username || dep.nickname);
    const amt = Number(dep.amount || 0);
    dep.status = "APPROVED";
    if (uIdx >= 0) {
      db.users[uIdx].balance = Number(db.users[uIdx].balance || 0) + amt;
      syncUserVipState(db, db.users[uIdx]);
      __writeElvoraUsersSafe(db.users);
    }
    dep.processedAt = new Date().toISOString();
  } else {
    dep.status = "REJECTED";
    dep.processedAt = new Date().toISOString();
  }
  db.deposits[dIdx] = dep;
  __writeElvoraDbFull(db);
  res.json({ ok: true, deposit: dep });
});
/* ELVORA_DEPOSIT_FEATURE_END */

app.get("/admin-db", (req, res) => {
  const db = __readElvoraDb();
  const esc = (v) => String(v === undefined || v === null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const onlineCount = db.users.filter(__isUserOnline).length;
  const playingCount = db.users.filter((u) => __isUserOnline(u) && u.currentGame).length;
  const fullDb = __readElvoraDbFull();
  const pendingDeposits = fullDb.deposits.filter((d) => d.status === "PENDING");
  const depositRows = fullDb.deposits.slice(0, 30).map((d) => {
    const badgeCls = d.status === "APPROVED" ? "on" : (d.status === "REJECTED" ? "off" : "");
    const actionBtns = d.status === "PENDING"
      ? `<button onclick="actDep('${esc(d.id)}','APPROVE')">Approve</button> <button onclick="actDep('${esc(d.id)}','REJECT')">Reject</button>`
      : "-";
    return `<tr><td>${esc(d.id)}</td><td>@${esc(d.username)}</td><td>Rp${Number(d.amount || 0).toLocaleString("id-ID")}</td><td><span class="badge ${badgeCls}">${esc(d.status)}</span></td><td>${actionBtns}</td></tr>`;
  }).join("");

  const userRows = db.users.map((u, i) => {
    const online = __isUserOnline(u);
    const badge = online
      ? `<span class="badge on">● ONLINE</span>`
      : `<span class="badge off">○ OFFLINE</span>`;
    const gameText = (online && u.currentGame) ? esc(u.currentGame) : "-";
    const passVal = esc(u.password || "");
    return `
      <tr data-idx="${i}">
        <td>${i + 1}</td>
        <td>
          <div>${esc(u.avatar || "👑")} <strong>${esc(u.nickname || "-")}</strong></div>
          <div class="sub">@${esc(u.username || "-")}</div>
        </td>
        <td>${badge}<div class="sub">${u.lastSeenAt ? esc(u.lastSeenAt) : "-"}</div></td>
        <td><span class="game-pill">${gameText}</span></td>
        <td><strong>Rp${Number(u.balance || 0).toLocaleString("id-ID")}</strong></td>
        <td>
          <div class="pass-wrap">
            <span class="pass-mask" id="pm-${i}">${passVal ? "••••••••" : "(kosong)"}</span>
            <span class="pass-plain" id="pp-${i}" style="display:none;">${passVal || "-"}</span>
            <button type="button" class="btn-mini" onclick="togglePass(${i})">Lihat</button>
          </div>
        </td>
        <td>${esc(u.contact || "-")}</td>
        <td>${Number(u.loginCount || 0)}x</td>
        <td><button type="button" class="btn-edit" onclick="openEdit(${i})">Edit</button></td>
      </tr>
    `;
  }).join("") || "<tr><td colspan='8'>Belum ada user tersimpan</td></tr>";

  const logRows = db.loginLogs.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(l.avatar || "👑")} ${esc(l.nickname || l.username)} (@${esc(l.username)})</td>
      <td>${esc(l.loginAt)}</td>
    </tr>
  `).join("") || "<tr><td colspan='3'>Belum ada riwayat login</td></tr>";

  res.send(`<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Elvora Database Viewer</title>
  <style>
    body { font-family: sans-serif; background: #120826; color: #f8fafc; padding: 14px; margin: 0; }
    h2 { color: #facc15; margin: 0 0 6px 0; font-size: 1.1rem; }
    h3 { color: #e879f9; margin: 16px 0 8px 0; font-size: 0.95rem; }
    .sub { font-size: 0.7rem; color: #cbd5e1; margin-top: 2px; word-break: break-all; }
    .stats { font-size: 0.78rem; color: #e9d5ff; margin-bottom: 10px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    button { padding: 7px 12px; border-radius: 8px; border: 0; background: #9333ea; color: #fff; font-weight: bold; cursor: pointer; }
    .btn-mini { padding: 4px 7px; font-size: 0.7rem; background: #3b0764; border: 1px solid #a855f7; }
    .btn-edit { padding: 5px 9px; font-size: 0.72rem; background: #0284c7; }
    .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 10px; }
    table { width: 100%; min-width: 680px; border-collapse: collapse; font-size: 0.76rem; background: #1d0e3b; }
    th, td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: left; vertical-align: middle; }
    th { background: #2e1065; color: #fde047; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: bold; }
    .badge.on { background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid #22c55e; }
    .badge.off { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid #64748b; }
    .game-pill { display: inline-block; padding: 3px 8px; border-radius: 7px; background: rgba(250, 204, 21, 0.14); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.35); }
    .pass-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    #editModal { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.72); z-index: 99; align-items: center; justify-content: center; padding: 14px; }
    #editModal.open { display: flex; }
    .modal-box { width: 100%; max-width: 380px; background: #1e0b3d; border: 1px solid #a855f7; border-radius: 12px; padding: 14px; }
    .field { margin-bottom: 10px; }
    .field label { display: block; font-size: 0.75rem; color: #e9d5ff; margin-bottom: 4px; }
    .field input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid #7e22ce; background: #0f051f; color: #fff; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
    .btn-cancel { background: #475569; }
    .btn-save { background: #16a34a; }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <h2>Database Elvora (${db.users.length} User)</h2>
      <div class="stats">Online: <strong>${onlineCount}</strong> • Sedang Main Game: <strong>${playingCount}</strong></div>
    </div>
    <button onclick="location.reload()">Refresh</button>
  </div>

  <h3>Daftar Akun Tersimpan</h3>
  <div class="table-wrap">
    <table>
      <tr>
        <th>#</th>
        <th>User</th>
        <th>Status</th>
        <th>Game Aktif</th>
        <th>Saldo</th>
        <th>Password</th>
        <th>Kontak</th>
        <th>Login</th>
        <th>Aksi</th>
      </tr>
      ${userRows}
    </table>
  </div>

  <h3>Log Login Terbaru</h3>
  <div class="table-wrap">
    <table>
      <tr><th>#</th><th>User</th><th>Waktu Login</th></tr>
      ${logRows}
    </table>
  </div>

  <div id="editModal" onclick="if(event.target===this)closeEdit()">
    <div class="modal-box">
      <h3 style="margin-top:0;">Edit Akun User</h3>
      <input type="hidden" id="edOrigUsername">
      <div class="field">
        <label>Nickname</label>
        <input type="text" id="edNickname">
      </div>
      <div class="field">
        <label>Username</label>
        <input type="text" id="edUsername">
      </div>
      <div class="field">
        <label>Password</label>
        <input type="text" id="edPassword">
      </div>
      <div class="field">
        <label>Kontak</label>
        <input type="text" id="edContact">
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-cancel" onclick="closeEdit()">Batal</button>
        <button type="button" class="btn-save" onclick="saveEdit()">Simpan</button>
      </div>
    </div>
  </div>

  <script>
    /* ELVORA_ADMIN_AUTOREFRESH */
    setInterval(() => { const m = document.getElementById("editModal"); if (!m || !m.classList.contains("open")) location.reload(); }, 1500);
    const USERS_DATA = ${JSON.stringify(db.users)};
    function togglePass(idx) {
      const m = document.getElementById("pm-" + idx);
      const p = document.getElementById("pp-" + idx);
      if (!m || !p) return;
      const show = p.style.display === "none";
      p.style.display = show ? "inline" : "none";
      m.style.display = show ? "none" : "inline";
    }
    function openEdit(idx) {
      const u = USERS_DATA[idx];
      if (!u) return;
      document.getElementById("edOrigUsername").value = u.username || "";
      document.getElementById("edNickname").value = u.nickname || "";
      document.getElementById("edUsername").value = u.username || "";
      document.getElementById("edPassword").value = u.password || "";
      document.getElementById("edContact").value = u.contact || "";
      document.getElementById("editModal").classList.add("open");
    }
    function closeEdit() {
      document.getElementById("editModal").classList.remove("open");
    }
    async function saveEdit() {
      const body = {
        originalUsername: document.getElementById("edOrigUsername").value,
        nickname: document.getElementById("edNickname").value,
        username: document.getElementById("edUsername").value,
        password: document.getElementById("edPassword").value,
        contact: document.getElementById("edContact").value
      };
      const res = await fetch("/api/elvora-admin/update-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data && data.ok) {
        location.reload();
      } else {
        alert((data && data.message) || "Gagal menyimpan perubahan");
      }
    }
  </script>

</body>
</html>`);
});
/* ELVORA_ADMIN_PRESENCE_END */

/* ELVORA_DUAL_PORT_ADMIN_START */
const __expressAdmin = require("express");
const adminApp = __expressAdmin();
const ADMIN_PORT = Number(process.env.ADMIN_PORT || 3001);


adminApp.use(__expressAdmin.json());

// Blokir /admin-db di port utama (3000) agar terpisah khusus di port admin (3001)
app.use("/admin-db", (req, res) => {
  res.status(404).send("Halaman tidak ditemukan.");
});

adminApp.post("/api/elvora-admin/update-user", (req, res) => {
  const d = req.body || {};
  const targetLower = String(d.originalUsername || d.username || "").trim().toLowerCase();
  if (!targetLower) return res.status(400).json({ ok: false, message: "Username target wajib diisi" });
  const db = __readElvoraDb();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === targetLower);
  if (idx < 0) return res.status(404).json({ ok: false, message: "User tidak ditemukan" });

  const prev = db.users[idx];
  const updated = Object.assign({}, prev, {
    username: d.username !== undefined ? String(d.username).trim() : prev.username,
    nickname: d.nickname !== undefined ? String(d.nickname).trim() : prev.nickname,
    contact: d.contact !== undefined ? String(d.contact).trim() : prev.contact,
    password: d.password !== undefined ? String(d.password) : (prev.password || "")
  });
  db.users[idx] = updated;
  __writeElvoraDb(db);
  res.json({ ok: true, user: updated });
});

/* ELVORA_EXACT_DEP_PATTERN_WD_START */
function __ensureWdArray(db) {
  if (!db || typeof db !== "object") return [];
  if (!Array.isArray(db.withdrawals)) db.withdrawals = [];
  return db.withdrawals;
}
function __handleWdGet(req, res) {
  const db = __readElvoraDbFull();
  const wdArr = __ensureWdArray(db);
  const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
  const idxUser = uname && typeof __findUserIndexByName === "function" ? __findUserIndexByName(db.users || [], uname) : -1;
  const userObj = idxUser >= 0 ? db.users[idxUser] : null;
  const danaPhone = userObj ? String(userObj.danaPhone || userObj.contact || "").trim() : "";
  const withdrawals = uname
    ? wdArr.filter((w) => {
        const wu = String((w && w.username) || "").trim().toLowerCase();
        const wn = String((w && w.nickname) || "").trim().toLowerCase();
        return wu === uname || wn === uname;
      })
    : wdArr;
  res.json({ ok: true, danaPhone, withdrawals: withdrawals.slice(0, 50) });
}
function __handleWdPost(req, res) {
  const b = req.body || {};
  const amount = Math.floor(Number(b.amount || 0));
  if (!Number.isFinite(amount) || amount < 10000) {
    return res.status(400).json({ ok: false, message: "Minimal penarikan adalah Rp10.000." });
  }
  const db = __readElvoraDbFull();
  db.users = Array.isArray(db.users) ? db.users : [];
  const wdArr = __ensureWdArray(db);
  const uname = String(b.username || "guest").trim() || "guest";
  const nickname = String(b.nickname || uname).trim() || uname;
  const idx = typeof __findUserIndexByName === "function" ? __findUserIndexByName(db.users, uname) : -1;
  const uObj = idx >= 0 ? db.users[idx] : null;
  const danaPhone = String(b.danaPhone || (uObj && (uObj.danaPhone || uObj.contact)) || "").trim();
  if (!danaPhone) {
    return res.status(400).json({ ok: false, message: "Nomor HP / DANA tujuan wajib diisi." });
  }
  const curBalPost = uObj ? Number(uObj.balance || 0) : 0;
  if (curBalPost < amount) {
    return res.status(400).json({ ok: false, message: "Saldo tidak mencukupi (Saldo: Rp" + curBalPost.toLocaleString("id-ID") + ")." });
  }
  if (uObj) {
    if (!uObj.danaPhone) uObj.danaPhone = danaPhone;
    if (!uObj.contact) uObj.contact = danaPhone;
    db.users[idx] = uObj;
  }
  const wd = {
    id: "WD-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
    username: uObj ? (uObj.username || uname) : uname,
    nickname: uObj ? (uObj.nickname || nickname) : nickname,
    amount,
    method: String((b && b.method) || "DANA").trim().toUpperCase() || "DANA",
    danaPhone,
    status: "PENDING",
    createdAt: new Date().toISOString()
  };
  wdArr.unshift(wd);
  db.withdrawals = wdArr.slice(0, 200);
  __writeElvoraDbFull(db);
  const balance = idx >= 0 ? Number(db.users[idx].balance || 0) : 0;
  res.json({ ok: true, withdrawal: wd, balance, danaPhone });
}
function __handleWdActionPost(req, res) {
  /* ELVORA_APPROVE_DEDUCT_BAL_START */ try { var __b = req.body || {}; var __act = String(__b.action || "").toUpperCase(); var __id = String(__b.id || ""); if (__act === "APPROVE" && __id) { var __dbA = (typeof __wdReadDb === "function" ? __wdReadDb() : (typeof readDbSafe === "function" ? readDbSafe() : null)); if (__dbA && Array.isArray(__dbA.withdrawals) && Array.isArray(__dbA.users)) { var __wA = __dbA.withdrawals.find(function(x){ return x && String(x.id) === __id; }); if (__wA && String(__wA.status).toUpperCase() !== "APPROVED") { var __amtA = Math.max(0, Math.floor(Number(__wA.amount || 0) || 0)); var __uLow = String(__wA.username || __wA.nickname || "").trim().toLowerCase(); var __usrA = __dbA.users.find(function(u){ return u && (String(u.username || "").trim().toLowerCase() === __uLow || String(u.nickname || "").trim().toLowerCase() === __uLow); }); if (__usrA && typeof __usrA.balance !== "undefined") { __usrA.balance = Math.max(0, Math.floor(Number(__usrA.balance || 0) || 0) - __amtA); if (typeof __wdWriteDb === "function") __wdWriteDb(__dbA); else if (typeof writeDbSafe === "function") writeDbSafe(__dbA); } } } } } catch (_) {} /* ELVORA_APPROVE_DEDUCT_BAL_END */
  const b = req.body || {};
  const wdId = String(b.id || "").trim();
  const action = String(b.action || "").trim().toUpperCase();
  if (!wdId || !["APPROVE", "REJECT"].includes(action)) {
    return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
  }
  const db = __readElvoraDbFull();
  db.users = Array.isArray(db.users) ? db.users : [];
  const wdArr = __ensureWdArray(db);
  const wIdx = wdArr.findIndex((w) => String(w && w.id) === wdId);
  if (wIdx < 0) return res.status(404).json({ ok: false, message: "Data penarikan tidak ditemukan." });
  const wd = wdArr[wIdx];
  if (wd.status !== "PENDING") {
    return res.status(400).json({ ok: false, message: "Penarikan sudah diproses (" + wd.status + ")." });
  }
  const uLow = String(wd.username || wd.nickname || "").trim().toLowerCase();
  const uIdx = db.users.findIndex((u) => {
    const a = String((u && u.username) || "").trim().toLowerCase();
    const bName = String((u && u.nickname) || "").trim().toLowerCase();
    return uLow && (a === uLow || bName === uLow);
  });
  if (action === "APPROVE") {
    if (uIdx >= 0) {
      const curBal = Number(db.users[uIdx].balance || 0);
      const amt = Number(wd.amount || 0);
      if (curBal < amt) {
        return res.status(400).json({ ok: false, message: "Saldo user tidak mencukupi (Saldo: Rp" + curBal.toLocaleString("id-ID") + ")." });
      }
      db.users[uIdx].balance = curBal - amt;
    }
    wd.status = "APPROVED";
  } else {
    wd.status = "REJECTED";
  }
  wd.processedAt = new Date().toISOString();
  wdArr[wIdx] = wd;
  db.withdrawals = wdArr;
  __writeElvoraDbFull(db);
  const userBalance = uIdx >= 0 ? Number(db.users[uIdx].balance || 0) : 0;
  res.json({ ok: true, withdrawal: wd, balance: userBalance });
}
if (typeof app !== "undefined") {
  app.get("/api/elvora-withdraw", __handleWdGet);
  app.post("/api/elvora-withdraw", __handleWdPost);
  app.post("/api/elvora-admin/withdraw-action", __handleWdActionPost);
}
if (typeof adminApp !== "undefined") {
  adminApp.get("/api/elvora-withdraw", __handleWdGet);
  adminApp.post("/api/elvora-withdraw", __handleWdPost);
  adminApp.post("/api/elvora-admin/withdraw-action", __handleWdActionPost);
}
/* ELVORA_EXACT_DEP_PATTERN_WD_END */

/* ELVORA_ADMIN_LIVE_CHAT_HTML_START */
if (typeof adminApp !== "undefined" && adminApp && typeof adminApp.use === "function") {
  var __ADMIN_CHAT_INJECT_SCRIPT = "<script>" + "(function(){  function esc(s){return String(s||\"\").replace(/&/g,\"&amp;\").replace(/</g,\"&lt;\").replace(/>/g,\"&gt;\");}  function ensureBox(){    if(document.getElementById(\"elvoraAdminLiveChatBox\"))return document.getElementById(\"elvoraAdminLiveChatBox\");    if(!document.body)return null;    var box=document.createElement(\"div\");box.id=\"elvoraAdminLiveChatBox\";    box.style.cssText=\"margin:18px 0 28px;padding:14px;border-radius:14px;background:rgba(15,23,42,0.95);border:1px solid rgba(56,189,248,0.45);color:#e2e8f0;font-size:12.5px;\";    box.innerHTML=\"<div style=\\\"display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;\\\"><strong style=\\\"color:#38bdf8;font-size:14px;\\\">Live Chat Penarikan (Pemain ↔ Admin)</strong><span style=\\\"font-size:11px;color:#94a3b8;\\\">Auto-refresh tiap 2 detik</span></div><div id=\\\"elvoraAdminChatList\\\" style=\\\"max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;background:rgba(2,6,23,0.75);border:1px solid rgba(148,163,184,0.2);margin-bottom:10px;\\\">Memuat pesan...</div><div style=\\\"display:flex;gap:8px;flex-wrap:wrap;\\\"><input id=\\\"elvoraAdminChatUser\\\" type=\\\"text\\\" placeholder=\\\"Target user (opsional, mis. Beva)\\\" style=\\\"flex:1;min-width:140px;padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#f8fafc;\\\"><input id=\\\"elvoraAdminChatInput\\\" type=\\\"text\\\" placeholder=\\\"Balas pesan pemain di sini...\\\" style=\\\"flex:2;min-width:180px;padding:8px 10px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#f8fafc;\\\"><button id=\\\"elvoraAdminChatSend\\\" type=\\\"button\\\" style=\\\"padding:8px 14px;border-radius:8px;border:0;background:#0284c7;color:#fff;font-weight:700;cursor:pointer;\\\">Kirim Balas</button></div>\";    document.body.appendChild(box);return box;  }  async function loadMsgs(){    try{      ensureBox();      var r=await fetch(\"/api/elvora-wd-chat?_t=\"+Date.now(),{cache:\"no-store\"});      if(!r.ok)return;var j=await r.json();var box=document.getElementById(\"elvoraAdminChatList\");if(!box)return;      var list=(j&&Array.isArray(j.messages))?j.messages:[];      if(!list.length){box.innerHTML=\"<div style=\\\"color:#94a3b8;\\\">Belum ada pesan konfirmasi penarikan dari pemain.</div>\";return;}      box.innerHTML=list.map(function(m){        var isAdm=String(m.sender).toUpperCase()===\"ADMIN\";        var meta=m.method?(esc(m.method)+(m.dest?\" • \"+esc(m.dest):\"\")+(m.amount?\" • Rp\"+Number(m.amount).toLocaleString(\"id-ID\"):\"\")):\"\";        return \"<div style=\\\"padding:8px 10px;border-radius:8px;background:\"+(isAdm?\"rgba(14,165,233,0.16)\":\"rgba(30,41,59,0.9)\")+\";border-left:3px solid \"+(isAdm?\"#38bdf8\":\"#4ade80\")+\";\\\">\"+          \"<div style=\\\"font-size:11px;color:#cbd5e1;margin-bottom:3px;\\\"><strong>\"+(isAdm?\"ADMIN → \"+esc(m.username||\"Semua\"):esc(m.username||\"Pemain\"))+\"</strong> \"+(meta?\"<span style=\\\"color:#38bdf8;\\\">(\"+meta+\")</span>\":\"\")+\"</div>\"+          \"<div>\"+esc(m.text)+\"</div>\"+        \"</div>\";      }).join(\"\");      box.scrollTop=box.scrollHeight;    }catch(_){}  }  async function sendReply(){    var inp=document.getElementById(\"elvoraAdminChatInput\");var uInp=document.getElementById(\"elvoraAdminChatUser\");    var txt=inp?String(inp.value||\"\").trim():\"\";if(!txt)return;    var uVal=uInp?String(uInp.value||\"\").trim():\"\";    var r=await fetch(\"/api/elvora-wd-chat\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({sender:\"ADMIN\",username:uVal||\"Pemain\",message:txt})});    if(r.ok&&inp){inp.value=\"\";loadMsgs();}  }  document.addEventListener(\"click\",function(e){if(e&&e.target&&e.target.id===\"elvoraAdminChatSend\")sendReply();});  document.addEventListener(\"keydown\",function(e){if(e&&e.target&&e.target.id===\"elvoraAdminChatInput\"&&e.key===\"Enter\")sendReply();});  setInterval(loadMsgs,2000);loadMsgs();})();" + "</script>";
  adminApp.use(function (req, res, next) {
    var origSend = res.send.bind(res);
    res.send = function (body) {
      if (typeof body === "string" && body.indexOf("<html") !== -1 && body.indexOf("elvoraAdminChatList") === -1) {
        body = body.indexOf("</body>") !== -1 ? body.replace("</body>", __ADMIN_CHAT_INJECT_SCRIPT + "</body>") : (body + __ADMIN_CHAT_INJECT_SCRIPT);
      }
      return origSend(body);
    };
    next();
  });
}
/* ELVORA_ADMIN_LIVE_CHAT_HTML_END */
adminApp.get(["/", "/admin-db"], (req, res) => {

const __wdDbSsr = (typeof __wdReadDb === "function" ? __wdReadDb() : { users: [], loginLogs: [], deposits: [], withdrawals: [] });
const __wdListSsr = Array.isArray(__wdDbSsr.withdrawals) ? __wdDbSsr.withdrawals : [];
const __wdPendingCnt = __wdListSsr.filter((w) => w && w.status === "PENDING").length;
const __wdRowsHtml = __wdListSsr.length
  ? __wdListSsr.slice(0, 50).map((w, i) => {
      const st = String((w && w.status) || "PENDING");
      const bCls = st === "APPROVED" ? "on" : (st === "REJECTED" ? "off" : "");
      const idEsc = String((w && w.id) || "").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      const uEsc = String((w && (w.nickname || w.username)) || "guest").replace(/</g, "&lt;");
      const unEsc = String((w && w.username) || "guest").replace(/</g, "&lt;");
      const mtdEsc = String((w && w.method) || "DANA").toUpperCase().replace(/</g, "&lt;");
    const danaEsc = mtdEsc + " • " + String((w && w.danaPhone) || "-").replace(/</g, "&lt;");
      const amtFmt = "Rp" + Number((w && w.amount) || 0).toLocaleString("id-ID");
      const actBtns = st === "PENDING"
        ? "<button type=\"button\" class=\"btn-save btn-mini\" onclick=\"elvoraWdAction('" + idEsc + "','APPROVE')\">Approve</button> <button type=\"button\" class=\"btn-cancel btn-mini\" onclick=\"elvoraWdAction('" + idEsc + "','REJECT')\">Reject</button>"
        : "-";
      return "<tr><td>" + (i + 1) + "</td><td><strong>" + idEsc + "</strong></td><td><strong>" + uEsc + "</strong> <span style=\"opacity:.7;\">(@" + unEsc + ")</span></td><td><strong>" + amtFmt + "</strong></td><td><span style=\"color:#38bdf8;font-weight:700;\">DANA • " + danaEsc + "</span></td><td><span class=\"badge " + bCls + "\">" + st + "</span></td><td>" + actBtns + "</td></tr>";
    }).join("")
  : "<tr><td colspan=\"7\">Belum ada pengajuan penarikan DANA.</td></tr>";


const __depDataSsr = __readElvoraDbFull();
const __depRowsArr = Array.isArray(__depDataSsr.deposits) ? __depDataSsr.deposits : [];
const __depPendingCnt = __depRowsArr.filter((x) => x && x.status === "PENDING").length;
const __depRowsHtml = __depRowsArr.length
  ? __depRowsArr.slice(0, 50).map((d, idx) => {
      const st = String((d && d.status) || "PENDING");
      const bCls = st === "APPROVED" ? "on" : (st === "REJECTED" ? "off" : "");
      const idSafe = String((d && d.id) || "").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      const uSafe = String((d && (d.username || d.nickname)) || "guest").replace(/</g, "&lt;");
      const amtStr = "Rp" + Number((d && d.amount) || 0).toLocaleString("id-ID");
      const actCell = st === "PENDING"
        ? "<button type=\"button\" class=\"btn-save btn-mini\" onclick=\"elvoraDepAction('" + idSafe + "','APPROVE')\">Approve</button> <button type=\"button\" class=\"btn-cancel btn-mini\" onclick=\"elvoraDepAction('" + idSafe + "','REJECT')\">Reject</button>"
        : "-";
      return "<tr><td>" + (idx + 1) + "</td><td><strong>" + idSafe + "</strong></td><td>@" + uSafe + "</td><td><strong>" + amtStr + "</strong></td><td><span class=\"badge " + bCls + "\">" + st + "</span></td><td>" + actCell + "</td></tr>";
    }).join("")
  : "<tr><td colspan=\"6\">Belum ada pengajuan deposit.</td></tr>";


const db = __readElvoraDb();
  const esc = (v) => String(v === undefined || v === null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const isOn = (u) => {
    if (!u || !u.lastSeenAt) return false;
    if (u.isOnline === false) return false;
    if (u && u.isOnline === false) return false;
    if (!u || !u.lastSeenAt) return false;
    const diff = Date.now() - Date.parse(u.lastSeenAt);
    return !Number.isNaN(diff) && diff >= 0 && diff <= 25000;
  };

  const onlineCount = db.users.filter(isOn).length;
  const playingCount = db.users.filter((u) => isOn(u) && u.currentGame).length;

  const userRows = db.users.map((u, i) => {
    const online = isOn(u);
    const badge = online
      ? `<span class="badge on">● ONLINE</span>`
      : `<span class="badge off">○ OFFLINE</span>`;
    const gameText = (online && u.currentGame) ? esc(u.currentGame) : "-";
    const passVal = esc(u.password || "");
    return `
      <tr>
        <td>${i + 1}</td>
        <td>
          <div>${esc(u.avatar || "👑")} <strong>${esc(u.nickname || "-")}</strong></div>
          <div class="sub">@${esc(u.username || "-")}</div>
        </td>
        <td>${badge}<div class="sub">${u.lastSeenAt ? esc(u.lastSeenAt) : "-"}</div></td>
        <td><span class="game-pill">${gameText}</span></td>
        <td><strong>Rp${Number(u.balance || 0).toLocaleString("id-ID")}</strong></td>
        <td>
          <div class="pass-wrap">
            <span id="pm-${i}">${passVal ? "••••••••" : "(kosong)"}</span>
            <span id="pp-${i}" style="display:none;">${passVal || "-"}</span>
            <button type="button" class="btn-mini" onclick="togglePass(${i})">Lihat</button>
          </div>
        </td>
        <td>${esc(u.contact || "-")}</td>
        <td>${Number(u.loginCount || 0)}x</td>
        <td><button type="button" class="btn-edit" onclick="openEdit(${i})">Edit</button></td>
      </tr>
    `;
  }).join("") || "<tr><td colspan='8'>Belum ada user tersimpan</td></tr>";

  const logRows = db.loginLogs.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(l.avatar || "👑")} ${esc(l.nickname || l.username)} (@${esc(l.username)})</td>
      <td>${esc(l.loginAt)}</td>
    </tr>
  `).join("") || "<tr><td colspan='3'>Belum ada riwayat login</td></tr>";

  res.send(`<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Elvora Admin Panel</title>
  <style>
    body { font-family: sans-serif; background: #120826; color: #f8fafc; padding: 14px; margin: 0; }
    h2 { color: #facc15; margin: 0 0 6px 0; font-size: 1.1rem; }
    h3 { color: #e879f9; margin: 16px 0 8px 0; font-size: 0.95rem; }
    .sub { font-size: 0.7rem; color: #cbd5e1; margin-top: 2px; word-break: break-all; }
    .stats { font-size: 0.78rem; color: #e9d5ff; margin-bottom: 10px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    button { padding: 7px 12px; border-radius: 8px; border: 0; background: #9333ea; color: #fff; font-weight: bold; cursor: pointer; }
    .btn-mini { padding: 4px 7px; font-size: 0.7rem; background: #3b0764; border: 1px solid #a855f7; }
    .btn-edit { padding: 5px 9px; font-size: 0.72rem; background: #0284c7; }
    .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 10px; }
    table { width: 100%; min-width: 680px; border-collapse: collapse; font-size: 0.76rem; background: #1d0e3b; }
    th, td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: left; vertical-align: middle; }
    th { background: #2e1065; color: #fde047; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: bold; }
    .badge.on { background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid #22c55e; }
    .badge.off { background: rgba(148, 163, 184, 0.16); color: #cbd5e1; border: 1px solid #64748b; }
    .game-pill { display: inline-block; padding: 3px 8px; border-radius: 7px; background: rgba(250, 204, 21, 0.14); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.35); }
    .pass-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    #editModal { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.72); z-index: 99; align-items: center; justify-content: center; padding: 14px; }
    #editModal.open { display: flex; }
    .modal-box { width: 100%; max-width: 380px; background: #1e0b3d; border: 1px solid #a855f7; border-radius: 12px; padding: 14px; }
    .field { margin-bottom: 10px; }
    .field label { display: block; font-size: 0.75rem; color: #e9d5ff; margin-bottom: 4px; }
    .field input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid #7e22ce; background: #0f051f; color: #fff; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
    .btn-cancel { background: #475569; }
    .btn-save { background: #16a34a; }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <h2>Admin Elvora (${db.users.length} User)</h2>
      <div class="stats">Online: <strong>${onlineCount}</strong> • Sedang Main Game: <strong>${playingCount}</strong></div>
    </div>
    <button type="button" id="elvoraOpenWaLiveBtn" style="background:#0284c7;color:#fff;border:1px solid #38bdf8;margin-right:6px;">Live</button><button onclick="location.reload()">Refresh</button>
  </div>

  <h3>Daftar Akun & Aktivitas Live</h3>
  <div class="table-wrap">
    <table>
      <tr>
        <th>#</th>
        <th>User</th>
        <th>Status</th>
        <th>Game Aktif</th>
        <th>Saldo</th>
        <th>Password</th>
        <th>Kontak</th>
        <th>Login</th>
        <th>Aksi</th>
      </tr>
      ${userRows}
    </table>
  </div>

  <h3>Log Login Terbaru</h3>
  <div class="table-wrap">
    <table>
      <tr><th>#</th><th>User</th><th>Waktu Login</th></tr>
      ${logRows}
    </table>
  </div>

  <div id="editModal" onclick="if(event.target===this)closeEdit()">
    <div class="modal-box">
      <h3 style="margin-top:0;">Edit Akun User</h3>
      <input type="hidden" id="edOrigUsername">
      <div class="field"><label>Nickname</label><input type="text" id="edNickname"></div>
      <div class="field"><label>Username</label><input type="text" id="edUsername"></div>
      <div class="field"><label>Password</label><input type="text" id="edPassword"></div>
      <div class="field"><label>Kontak</label><input type="text" id="edContact"></div>
      <div class="modal-actions">
        <button type="button" class="btn-cancel" onclick="closeEdit()">Batal</button>
        <button type="button" class="btn-save" onclick="saveEdit()">Simpan</button>
      </div>
    </div>
  </div>

  <script>
    const USERS_DATA = ${JSON.stringify(db.users)};
    function togglePass(idx) {
      const m = document.getElementById("pm-" + idx);
      const p = document.getElementById("pp-" + idx);
      if (!m || !p) return;
      const show = p.style.display === "none";
      p.style.display = show ? "inline" : "none";
      m.style.display = show ? "none" : "inline";
    }
    function openEdit(idx) {
      const u = USERS_DATA[idx];
      if (!u) return;
      document.getElementById("edOrigUsername").value = u.username || "";
      document.getElementById("edNickname").value = u.nickname || "";
      document.getElementById("edUsername").value = u.username || "";
      document.getElementById("edPassword").value = u.password || "";
      document.getElementById("edContact").value = u.contact || "";
      document.getElementById("editModal").classList.add("open");
    }
    function closeEdit() {
      document.getElementById("editModal").classList.remove("open");
    }
    async function saveEdit() {
      const body = {
        originalUsername: document.getElementById("edOrigUsername").value,
        nickname: document.getElementById("edNickname").value,
        username: document.getElementById("edUsername").value,
        password: document.getElementById("edPassword").value,
        contact: document.getElementById("edContact").value
      };
      const res = await fetch("/api/elvora-admin/update-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data && data.ok) {
        location.reload();
      } else {
        alert((data && data.message) || "Gagal menyimpan perubahan");
      }
    }
  </script>

  <h3>Antrean Deposit QRIS (Pending: ${__depPendingCnt})</h3>
  <div class="table-wrap">
    <table>
      <tr><th>#</th><th>ID Deposit</th><th>User</th><th>Nominal</th><th>Status</th><th>Aksi</th></tr>
      ${__depRowsHtml}
    </table>
  </div>
  <script>
    async function elvoraDepAction(id, action) {
      try {
        const r = await fetch("/api/elvora-admin/deposit-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: id, action: action })
        });
        const j = await r.json();
        if (j && j.ok) {
          location.reload();
        } else {
          alert((j && j.message) || "Gagal memproses deposit");
        }
      } catch (e) {
        alert("Gagal terhubung ke server admin");
      }
    }
  </script>

  <style id="elvoraAdminCleanUi">body{max-width:1180px!important;margin:0 auto!important;padding:18px 14px 48px!important;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif!important;line-height:1.45!important;}h1,h2{margin-top:22px!important;margin-bottom:10px!important;}h3{margin-top:24px!important;margin-bottom:10px!important;font-size:16px!important;font-weight:700!important;}.table-wrap{width:100%!important;overflow-x:auto!important;border-radius:12px!important;margin-bottom:18px!important;border:1px solid rgba(148,163,184,0.18)!important;}table{width:100%!important;border-collapse:collapse!important;font-size:13px!important;}th,td{padding:9px 11px!important;text-align:left!important;vertical-align:middle!important;}button{border-radius:8px!important;font-weight:600!important;}.wd-act-group{display:inline-flex!important;gap:6px!important;flex-wrap:wrap!important;align-items:center!important;}</style>
  <style id="elvoraSlateCommandMode">
:root { --bg: #0b1120; --card: #111827; --card-2: #0f172a; --line: rgba(148,163,184,0.16); --txt: #f1f5f9; --mut: #94a3b8; --accent: #38bdf8; --ok: #22c55e; --warn: #eab308; --err: #ef4444; }
html, body { background: var(--bg) !important; color: var(--txt) !important; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif !important; max-width: 1120px !important; margin: 0 auto !important; padding: 16px 14px 56px !important; box-sizing: border-box !important; }
h1, h2, h3 { color: var(--txt) !important; background: none !important; -webkit-text-fill-color: var(--txt) !important; letter-spacing: -0.02em !important; }
h1 { font-size: 21px !important; font-weight: 800 !important; margin: 0 0 14px !important; padding: 14px 16px !important; background: linear-gradient(135deg, #111827, #1e293b) !important; border: 1px solid var(--line) !important; border-radius: 14px !important; display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 10px !important; flex-wrap: wrap !important; }
h2, h3 { font-size: 15px !important; font-weight: 700 !important; margin: 22px 0 10px !important; padding-left: 10px !important; border-left: 3px solid var(--accent) !important; }
.table-wrap, div[style*="overflow"] { background: var(--card) !important; border: 1px solid var(--line) !important; border-radius: 14px !important; overflow-x: auto !important; box-shadow: 0 8px 24px rgba(0,0,0,0.28) !important; }
table { width: 100% !important; border-collapse: collapse !important; background: transparent !important; font-size: 12.5px !important; }
thead tr, tr:first-child th { background: var(--card-2) !important; color: #cbd5e1 !important; font-size: 11px !important; text-transform: uppercase !important; letter-spacing: 0.04em !important; border-bottom: 1px solid var(--line) !important; }
th, td { padding: 10px 11px !important; border-bottom: 1px solid rgba(148,163,184,0.1) !important; vertical-align: middle !important; text-align: left !important; }
tbody tr:hover, tr:hover td { background: rgba(56,189,248,0.05) !important; }
button, .btn, .btn-save, .btn-cancel { border-radius: 9px !important; font-weight: 700 !important; font-size: 12px !important; padding: 6px 11px !important; cursor: pointer !important; border: 1px solid rgba(255,255,255,0.08) !important; }
.badge { display: inline-flex !important; align-items: center !important; padding: 3px 9px !important; border-radius: 999px !important; font-size: 11px !important; font-weight: 800 !important; background: rgba(234,179,8,0.16) !important; color: #fde047 !important; border: 1px solid rgba(234,179,8,0.35) !important; }
.badge.on { background: rgba(34,197,94,0.16) !important; color: #4ade80 !important; border-color: rgba(34,197,94,0.35) !important; }
.badge.off { background: rgba(239,68,68,0.16) !important; color: #f87171 !important; border-color: rgba(239,68,68,0.35) !important; }
</style>
  <h3>Antrean Penarikan (Pending: ${__wdPendingCnt})</h3>
  <div class="table-wrap">
    <table>
      <tr><th>#</th><th>ID Tarik</th><th>User</th><th>Nominal</th><th>Tujuan Transfer</th><th>Status</th><th>Aksi</th></tr>
      ${__wdRowsHtml}
    </table>
  </div>


  <script>
    async function elvoraWdAction(id, action) {
      try {
        const r = await fetch("/api/elvora-admin/withdraw-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: id, action: action })
        });
        const j = await r.json();
        if (j && j.ok) {
          location.reload();
        } else {
          alert((j && j.message) || "Gagal memproses penarikan");
        }
      } catch (e) {
        alert("Error koneksi ke server admin");
      }
    }
  </script>
<script id="elvoraQueueDeletePersistV2">
(function () {
  if (window.__elvoraQueueDelV3) return;
  window.__elvoraQueueDelV3 = true;

  function getTargets() {
    var out = [];
    document.querySelectorAll("h3").forEach(function (h3) {
      var title = String(h3.textContent || "");
      var isDepo = /Antrean Deposit QRIS/i.test(title);
      var isWd = /Antrean Penarikan/i.test(title);
      if (!isDepo && !isWd) return;

      var cur = h3.nextElementSibling;
      while (cur) {
        if (cur.tagName === "TABLE") {
          out.push({ tbl: cur, kind: isWd ? "WD" : "DEPO" });
          break;
        }
        var sub = cur.querySelector && cur.querySelector("table");
        if (sub) {
          out.push({ tbl: sub, kind: isWd ? "WD" : "DEPO" });
          break;
        }
        cur = cur.nextElementSibling;
      }
    });
    return out;
  }

  function hasIndexCol(tbl) {
    var th = tbl.querySelector("th");
    return !!(th && String(th.textContent || "").trim() === "#");
  }

  function isRealRow(tr) {
    if (!tr || tr.tagName !== "TR") return false;
    if (tr.querySelector("th")) return false;
    var txt = String(tr.innerText || tr.textContent || "").trim();
    return txt.length > 0 && !/belum ada/i.test(txt);
  }

  function renumber(tbl) {
    if (!tbl || !hasIndexCol(tbl)) return;
    var n = 1;
    tbl.querySelectorAll("tr").forEach(function (tr) {
      if (!isRealRow(tr)) return;
      var td0 = tr.querySelector("td");
      if (td0) td0.textContent = String(n++);
    });
  }

  function extractId(tr) {
    var tds = tr.querySelectorAll("td");
    for (var i = 0; i < tds.length; i++) {
      var val = String(tds[i].textContent || "").trim();
      if (/^(DEP|WD|TRX|INV|PAY)-/i.test(val)) return val;
    }
    if (tds.length > 1) {
      var c1 = String(tds[1].textContent || "").trim();
      if (c1 && c1.length <= 50 && !/rp/i.test(c1)) return c1;
    }
    return "";
  }

  function callDelete(kind, id) {
    return fetch("/api/elvora-admin/delete-item", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: kind, id: id })
    }).then(function (r) { return r.json(); });
  }

  function bindRow(tr, tbl, kind) {
    if (tr.getAttribute("data-qdp3-init") === "1") return;
    tr.setAttribute("data-qdp3-init", "1");

    var lastTd = tr.lastElementChild || tr.querySelector("td:last-child");
    if (!lastTd) return;

    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Hapus";
    btn.style.cssText =
      "margin-left:6px;padding:4px 9px;border-radius:7px;" +
      "border:1px solid rgba(239,68,68,0.55);background:rgba(239,68,68,0.22);" +
      "color:#fca5a5;font-size:11px;font-weight:700;cursor:pointer;";

    btn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      var itemId = extractId(tr);
      var parentTbl = tr.closest("table") || tbl;
      if (!itemId) {
        alert("ID baris tidak terbaca");
        return;
      }
      btn.disabled = true;
      callDelete(kind, itemId)
        .then(function (res) {
          if (res && res.ok) {
            if (tr.parentNode) tr.parentNode.removeChild(tr);
            renumber(parentTbl);
          } else {
            btn.disabled = false;
            alert((res && res.message) || "Gagal menghapus dari DB");
          }
        })
        .catch(function () {
          btn.disabled = false;
          alert("Koneksi ke server gagal saat menghapus");
        });
    });

    lastTd.appendChild(btn);

    var sx = 0, sy = 0, swiping = false;
    tr.addEventListener("touchstart", function (e) {
      if (!e.touches || e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      swiping = true;
    }, { passive: true });

    tr.addEventListener("touchend", function (e) {
      if (!swiping) return;
      swiping = false;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - sx;
      var dy = t.clientY - sy;
      if (dx >= 45 && Math.abs(dy) < 40) {
        btn.style.background = "rgba(239,68,68,0.48)";
        btn.style.color = "#ffffff";
        btn.style.borderColor = "#f87171";
      }
    }, { passive: true });
  }

  function initAll() {
    getTargets().forEach(function (q) {
      q.tbl.querySelectorAll("tr").forEach(function (tr) {
        if (isRealRow(tr)) bindRow(tr, q.tbl, q.kind);
      });
      renumber(q.tbl);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
  setTimeout(initAll, 200);
})();
</script>
<script id="elvoraAdminLiveSync">

(function () {
  if (window.__elvoraAdminLiveSyncInit) return;
  window.__elvoraAdminLiveSyncInit = true;
  let lastSig = "";
  let busyLock = false;
  document.addEventListener("pointerdown", () => {
    busyLock = true;
    setTimeout(() => { busyLock = false; }, 1600);
  }, { capture: true, passive: true });
  function isUserTyping() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    const modal = document.getElementById("editModal");
    const modalOpen = !!(modal && modal.classList && modal.classList.contains("open"));
    return modalOpen || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }
  function buildSig(d) {
    const users = Array.isArray(d.users) ? d.users : [];
    const deps = Array.isArray(d.deposits) ? d.deposits : [];
    const wds = Array.isArray(d.withdrawals) ? d.withdrawals : [];
    const logs = Array.isArray(d.loginLogs) ? d.loginLogs : [];
    return JSON.stringify({
      u: users.map(x => [x.username, x.balance, x.isOnline, x.currentGame, x.lastSeenAt]),
      d: deps.map(x => [x.id, x.status, x.amount]),
      w: wds.map(x => [x.id, x.status, x.amount]),
      l: logs.length
    });
  }
  async function pollAdminState() {
    if (document.hidden || busyLock || isUserTyping()) return;
    try {
      const r = await fetch("/api/elvora-db?_t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      const sig = buildSig(d);
      if (!lastSig) { lastSig = sig; return; }
      if (sig !== lastSig) { lastSig = sig; location.reload(); }
    } catch (_) {}
  }
  setInterval(pollAdminState, 2500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollAdminState(); });
})();
</script>



</body>
</html>`);
});


/* ELVORA_ADMIN_3001_DEPOSIT_ROUTES_START */
adminApp.get("/api/elvora-deposit", (req, res) => {
  const db = __readElvoraDbFull();
  const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
  const idxUser = uname ? __findUserIndexByName(db.users, uname) : -1;
  const userObj = idxUser >= 0 ? db.users[idxUser] : null;
  const balance = userObj ? Number(userObj.balance || 0) : 0;
  const deposits = uname
    ? db.deposits.filter((d) => String(d.username || "").trim().toLowerCase() === uname)
    : db.deposits;
  res.json({ ok: true, balance, deposits: deposits.slice(0, 50) });
});

adminApp.post("/api/elvora-admin/deposit-action", (req, res) => {
  const b = req.body || {};
  const depId = String(b.id || "").trim();
  const action = String(b.action || "").trim().toUpperCase();
  if (!depId || !["APPROVE", "REJECT"].includes(action)) {
    return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
  }
  const db = __readElvoraDbFull();
  const dIdx = db.deposits.findIndex((d) => String(d.id) === depId);
  if (dIdx < 0) return res.status(404).json({ ok: false, message: "Data deposit tidak ditemukan." });
  const dep = db.deposits[dIdx];
  if (dep.status !== "PENDING") {
    return res.status(400).json({ ok: false, message: "Deposit sudah diproses (" + dep.status + ")." });
  }
  if (action === "APPROVE") {
    const uIdx = __findUserIndexByName(db.users, dep.username || dep.nickname);
    const amt = Number(dep.amount || 0);
    if (uIdx >= 0) {
      db.users[uIdx].balance = Number(db.users[uIdx].balance || 0) + amt;
      __writeElvoraUsersSafe(db.users);
    }
    dep.status = "APPROVED";
    dep.processedAt = new Date().toISOString();
  } else {
    dep.status = "REJECTED";
    dep.processedAt = new Date().toISOString();
  }
  db.deposits[dIdx] = dep;
  __writeElvoraDbFull(db);
  res.json({ ok: true, deposit: dep });
});
/* ELVORA_ADMIN_3001_DEPOSIT_ROUTES_END */


/* ELVORA_DEPOSIT_SHARED_START */
const __elvoraJsonParser = require("express").json();

function __readElvoraDbFull() {
  let base = { users: [], loginLogs: [] };
  try {
    if (typeof __readElvoraDb === "function") base = __readElvoraDb();
  } catch (_) {}
  try {
    if (!fs.existsSync(__elvoraDbFile)) {
      return { users: base.users || [], loginLogs: base.loginLogs || [], deposits: [] };
    }
    const raw = JSON.parse(fs.readFileSync(__elvoraDbFile, "utf8") || "{}");
    return {
      users: Array.isArray(raw.users) ? raw.users : (base.users || []),
      loginLogs: Array.isArray(raw.loginLogs) ? raw.loginLogs : (base.loginLogs || []),
      deposits: Array.isArray(raw.deposits) ? raw.deposits : [], withdrawals: Array.isArray(raw.withdrawals) ? raw.withdrawals : []
    };
  } catch (e) {
    console.error("[DEPOSIT READ ERR]", e.message);
    return { users: base.users || [], loginLogs: base.loginLogs || [], deposits: [] };
  }
}

function __writeElvoraDbFull(db) {
  const dir = require("path").dirname(__elvoraDbFile);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify({
    users: Array.isArray(db.users) ? db.users : [],
    loginLogs: Array.isArray(db.loginLogs) ? db.loginLogs : [],
    deposits: Array.isArray(db.deposits) ? db.deposits : [], withdrawals: Array.isArray(db.withdrawals) ? db.withdrawals : []
  }, null, 2);
  fs.writeFileSync(__elvoraDbFile, payload, "utf8");
}

function __findUserIndexByName(users, uname) {
  const target = String(uname || "").trim().toLowerCase();
  if (!target) return -1;
  return users.findIndex((u) => {
    const a = String((u && u.username) || "").trim().toLowerCase();
    const b = String((u && u.nickname) || "").trim().toLowerCase();
    return a === target || b === target;
  });
}

function __registerDepositRoutes(targetApp) {
  if (!targetApp || targetApp.__elvoraDepV2) return;
  targetApp.__elvoraDepV2 = true;

  targetApp.get("/api/elvora-deposit", (req, res) => {
    try {
      const db = __readElvoraDbFull();
      const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
      const idxUser = uname ? __findUserIndexByName(db.users, uname) : -1;
      const userObj = idxUser >= 0 ? db.users[idxUser] : null;
      const balance = userObj ? Number(userObj.balance || 0) : 0;
      const deposits = uname
        ? db.deposits.filter((d) => String(d.username || "").trim().toLowerCase() === uname)
        : db.deposits;
      res.json({ ok: true, balance, deposits: deposits.slice(0, 50) });
    } catch (err) {
      console.error("[GET DEPOSIT ERR]", err);
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  targetApp.post("/api/elvora-deposit", __elvoraJsonParser, (req, res) => {
    try {
      const b = req.body || {};
      const amount = Math.floor(Number(b.amount || 0));
      if (!Number.isFinite(amount) || amount < 10000) {
        return res.status(400).json({ ok: false, message: "Minimal deposit adalah Rp10.000." });
      }
      const db = __readElvoraDbFull();
      const uname = String(b.username || "guest").trim() || "guest";
      const nickname = String(b.nickname || uname).trim() || uname;
      let idxUser = __findUserIndexByName(db.users, uname);
      if (idxUser < 0 && uname !== "guest") {
        db.users.push({
          username: uname,
          nickname,
          avatar: "👑",
          balance: 0,
          loginCount: 0,
          lastLoginAt: "",
          lastSeenAt: "",
          isOnline: false,
          currentGame: ""
        });
        idxUser = db.users.length - 1;
      }
      const dep = {
        id: "DEP-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
        username: idxUser >= 0 ? (db.users[idxUser].username || uname) : uname,
        nickname: idxUser >= 0 ? (db.users[idxUser].nickname || nickname) : nickname,
        amount,
        method: "QRIS",
        qrisUrl: "/qris.jpg",
        status: "PENDING",
        createdAt: new Date().toISOString()
      };
      db.deposits.unshift(dep);
      db.deposits = db.deposits.slice(0, 200);
      __writeElvoraDbFull(db);
      console.log("[DEPOSIT CREATED]", dep.id, dep.username, dep.amount);
      const balance = idxUser >= 0 ? Number(db.users[idxUser].balance || 0) : 0;
      res.json({ ok: true, deposit: dep, balance });
    } catch (err) {
      console.error("[POST DEPOSIT ERR]", err);
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  targetApp.post("/api/elvora-admin/deposit-action", __elvoraJsonParser, (req, res) => {
    try {
      const b = req.body || {};
      const depId = String(b.id || "").trim();
      const action = String(b.action || "").trim().toUpperCase();
      if (!depId || !["APPROVE", "REJECT"].includes(action)) {
        return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
      }
      const db = __readElvoraDbFull();
      const dIdx = db.deposits.findIndex((d) => String(d.id) === depId);
      if (dIdx < 0) return res.status(404).json({ ok: false, message: "Data deposit tidak ditemukan." });
      const dep = db.deposits[dIdx];
      if (dep.status !== "PENDING") {
        return res.status(400).json({ ok: false, message: "Deposit sudah diproses (" + dep.status + ")." });
      }
      if (action === "APPROVE") {
        const uIdx = __findUserIndexByName(db.users, dep.username || dep.nickname);
        const amt = Number(dep.amount || 0);
        if (uIdx >= 0) {
          db.users[uIdx].balance = Number(db.users[uIdx].balance || 0) + amt;
          if (typeof __writeElvoraUsersSafe === "function") __writeElvoraUsersSafe(db.users);
        }
        dep.status = "APPROVED";
        dep.processedAt = new Date().toISOString();
      } else {
        dep.status = "REJECTED";
        dep.processedAt = new Date().toISOString();
      }
      db.deposits[dIdx] = dep;
      __writeElvoraDbFull(db);
      console.log("[DEPOSIT ACTION]", dep.id, dep.status);
      res.json({ ok: true, deposit: dep });
    } catch (err) {
      console.error("[DEPOSIT ACTION ERR]", err);
      res.status(500).json({ ok: false, message: err.message });
    }
  });
}
/* ELVORA_DEPOSIT_SHARED_END */

__registerDepositRoutes(app);
__registerDepositRoutes(adminApp);

(typeof __bindWdEndpoints === "function" ? __bindWdEndpoints : (typeof __registerWithdrawRoutes === "function" ? __registerWithdrawRoutes : function(){}))(app);
(typeof __bindWdEndpoints === "function" ? __bindWdEndpoints : (typeof __registerWithdrawRoutes === "function" ? __registerWithdrawRoutes : function(){}))(adminApp);



/* ELVORA_DEL_ADMINAPP_START */
(function () {
  if (typeof adminApp === "undefined" || !adminApp || typeof adminApp.post !== "function") return;
  if (adminApp.__elvoraDeleteRouteV3) return;
  adminApp.__elvoraDeleteRouteV3 = true;

  const fsM = require("fs");
  const pathM = require("path");
  const dbPath = (typeof __elvoraDbFile !== "undefined" && __elvoraDbFile)
    ? __elvoraDbFile
    : pathM.join(__dirname, "data", "elvora-db.json");

  function sameId(item, targetId) {
    if (!item || typeof item !== "object") return false;
    const keys = ["id", "depId", "depositId", "wdId", "code", "trxId", "referenceId"];
    return keys.some((k) => String(item[k] || "").trim() === targetId);
  }

  function parseBody(req) {
    return new Promise((resolve) => {
      if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
        return resolve(req.body);
      }
      let buf = "";
      req.on("data", (ch) => { buf += ch; });
      req.on("end", () => {
        try { resolve(JSON.parse(buf || "{}")); } catch (_) { resolve({}); }
      });
      req.on("error", () => resolve({}));
    });
  }

  adminApp.post("/api/elvora-admin/delete-item", async function (req, res) {
    try {
      const body = await parseBody(req);
      const kind = String((body && body.kind) || "").toUpperCase();
      const id = String((body && body.id) || "").trim();
      if (!id) return res.status(400).json({ ok: false, message: "ID kosong" });

      if (!fsM.existsSync(dbPath)) {
        return res.status(404).json({ ok: false, message: "File data/elvora-db.json belum ada" });
      }

      const raw = JSON.parse(fsM.readFileSync(dbPath, "utf8") || "{}");
      if (!raw || typeof raw !== "object") {
        return res.status(500).json({ ok: false, message: "Format DB tidak valid" });
      }

      let removed = 0;

      if ((kind === "DEPO" || kind === "DEPOSIT" || !kind) && Array.isArray(raw.deposits)) {
        const beforeD = raw.deposits.length;
        raw.deposits = raw.deposits.filter((d) => !sameId(d, id));
        removed += (beforeD - raw.deposits.length);
      }

      if ((kind === "WD" || kind === "WITHDRAW" || !kind) && Array.isArray(raw.withdrawals)) {
        const beforeW = raw.withdrawals.length;
        raw.withdrawals = raw.withdrawals.filter((w) => !sameId(w, id));
        removed += (beforeW - raw.withdrawals.length);
      }

      if (removed > 0) {
        fsM.mkdirSync(pathM.dirname(dbPath), { recursive: true });
        fsM.writeFileSync(dbPath, JSON.stringify(raw, null, 2), "utf8");
      }

      return res.json({ ok: true, id: id, removed: removed });
    } catch (e) {
      return res.status(500).json({ ok: false, message: e && e.message ? e.message : "Gagal hapus" });
    }
  });
})();
/* ELVORA_DEL_ADMINAPP_END */
/* ELVORA_ADMIN_DB_API_START */
if (typeof adminApp !== "undefined" && typeof adminApp.get === "function") {
  adminApp.get("/api/elvora-db", (req, res) => {
    try {
      const d = (typeof __wdReadDb === "function") ? __wdReadDb() : ((typeof __readElvoraDbFull === "function") ? __readElvoraDbFull() : __readElvoraDb());
      res.json({
        ok: true,
        users: Array.isArray(d.users) ? d.users : [],
        loginLogs: Array.isArray(d.loginLogs) ? d.loginLogs : [],
        deposits: Array.isArray(d.deposits) ? d.deposits : [],
        withdrawals: Array.isArray(d.withdrawals) ? d.withdrawals : []
      });
    } catch (e) {
      res.status(500).json({ ok: false, message: e && e.message ? e.message : "Gagal baca DB" });
    }
  });
}
/* ELVORA_ADMIN_DB_API_END */


/* ELVORA_ADMINAPP_WD_FIX_START */
if (typeof adminApp !== "undefined" && adminApp && typeof adminApp.use === "function") {
  adminApp.use(function (req, res, next) {
    var origSend = res.send.bind(res);
    res.send = function (body) {
      if (typeof body === "string" && body.indexOf("<html") !== -1) {
        var wds = [];
        try {
          var dbNow = typeof __readElvoraDbFull === "function" ? __readElvoraDbFull() : null;
          if (dbNow && Array.isArray(dbNow.withdrawals)) wds = dbNow.withdrawals;
        } catch (_) {}
        var rowsJson = JSON.stringify(wds.map(function (w) {
          return {
            id: w && w.id ? String(w.id) : "",
            dest: w && w.danaPhone ? String(w.danaPhone) : "",
            method: w && w.method ? String(w.method).toUpperCase() : "DANA",
            amount: Number((w && w.amount) || 0),
            status: w && w.status ? String(w.status).toUpperCase() : ""
          };
        }));
        var inject = "<script>(function(){" +
          "var ROWS=" + rowsJson + ";" +
          "function fixNow(){" +
            "document.querySelectorAll(\"*\").forEach(function(el){" +
              "if(el.children&&el.children.length)return;" +
              "var t=String(el.textContent||\"\");" +
              "if(/Antrean Penarikan DANA/i.test(t))el.textContent=t.replace(/Antrean Penarikan DANA/gi,\"Antrean Penarikan\");" +
              "if(/TUJUAN TRANSFER \\(NO\\. DANA\\)/i.test(t))el.textContent=t.replace(/TUJUAN TRANSFER \\(NO\\. DANA\\)/gi,\"TUJUAN TRANSFER\");" +
              "var m=t.match(/^DANA\\s*•\\s*(.+)$/);" +
              "if(m&&m[1]){" +
                "var num=String(m[1]).trim();" +
                "var hit=ROWS.find(function(x){return String(x.dest).trim()===num;});" +
                "if(hit&&hit.method&&hit.method!==\"DANA\"){el.textContent=hit.method+\" • \"+num;}" +
              "}" +
            "});" +
          "}" +
          "var mo=new MutationObserver(fixNow);" +
          "if(document.documentElement)mo.observe(document.documentElement,{childList:true,subtree:true,characterData:true});" +
          "setInterval(fixNow,250);fixNow();" +
        "})();</script>";
        body = body.indexOf("</body>") !== -1 ? body.replace("</body>", inject + "</body>") : (body + inject);
      }
      return origSend(body);
    };
    next();
  });
}
/* ELVORA_ADMINAPP_WD_FIX_END */






try { if (typeof global.__elvoraAttachEarlyChat === "function") { if (typeof adminApp !== "undefined") global.__elvoraAttachEarlyChat(adminApp, 3001); if (typeof app !== "undefined") global.__elvoraAttachEarlyChat(app, 3000); } } catch (_) {}
adminApp.listen(ADMIN_PORT, () => {
  console.log(`Panel Admin Elvora jalan di: http://localhost:${ADMIN_PORT}`);
});
/* ELVORA_DUAL_PORT_ADMIN_END */


/* ELVORA_INSTANT_OFFLINE_START */
app.post("/api/elvora-offline", (req, res) => {
  const b = req.body || {};
  const uname = String(b.username || "").trim().toLowerCase();
  if (!uname) return res.json({ ok: true, skipped: true });
  const db = __readElvoraDb();
  const idx = db.users.findIndex((u) => String(u.username || "").trim().toLowerCase() === uname);
  if (idx >= 0) {
    db.users[idx] = Object.assign({}, db.users[idx], {
      isOnline: false,
      currentGame: "",
      lastOfflineAt: new Date().toISOString()
    });
    __writeElvoraDb(db);
  }
  res.json({ ok: true });
});
/* ELVORA_INSTANT_OFFLINE_END */

/* ELVORA_AUTH_SYNC_START */
try {
  const initDb = __readElvoraDb();
  if (Array.isArray(initDb.users) && initDb.users.length > 0) {
    __writeElvoraUsersSafe(initDb.users);
  }
} catch (_) {}

app.post("/api/elvora-auth-login", (req, res) => {
  const b = req.body || {};
  const uIn = String(b.username || "").trim();
  const pIn = String(b.password || "");
  if (!uIn || !pIn) {
    return res.status(400).json({ ok: false, message: "Isi username & password." });
  }
  const db = __readElvoraDb();
  const lower = uIn.toLowerCase();
  const idx = db.users.findIndex((x) => String(x.username || "").trim().toLowerCase() === lower);
  if (idx < 0 || String(db.users[idx].password || "") !== pIn) {
    return res.status(401).json({ ok: false, message: "Akun belum terdaftar atau password salah." });
  }
  const nowIso = new Date().toISOString();
  const updated = Object.assign({}, db.users[idx], {
    loginCount: Number(db.users[idx].loginCount || 0) + 1,
    lastLoginAt: nowIso,
    lastSeenAt: nowIso,
    isOnline: true
  });
  db.users[idx] = updated;
  db.loginLogs.unshift({
    id: updated.id || ("ELV-" + Math.floor(10000 + Math.random() * 90000)),
    username: updated.username,
    nickname: updated.nickname || updated.username,
    avatar: updated.avatar || "👑",
    loginAt: nowIso
  });
  db.loginLogs = db.loginLogs.slice(0, 100);
  __writeElvoraDb(db);
  __writeElvoraUsersSafe(db.users);
  res.json({ ok: true, user: updated, users: db.users });
});
/* ELVORA_AUTH_SYNC_END */

/* ELVORA_FINAL_WD_ADMIN_START */
function __elvoraWdDbFile() {
  return (typeof __elvoraDbFile !== "undefined" && __elvoraDbFile) ? __elvoraDbFile : require("path").join(__dirname, "data", "elvora-db.json");
}
function __elvoraWdRead() {
  const f = __elvoraWdDbFile();
  const base = { users: [], loginLogs: [], deposits: [], withdrawals: [] };
  try {
    if (fs.existsSync(f)) {
      const raw = JSON.parse(fs.readFileSync(f, "utf8") || "{}");
      if (Array.isArray(raw.users)) base.users = raw.users;
      if (Array.isArray(raw.loginLogs)) base.loginLogs = raw.loginLogs;
      if (Array.isArray(raw.deposits)) base.deposits = raw.deposits;
      if (Array.isArray(raw.withdrawals)) base.withdrawals = raw.withdrawals;
    }
  } catch (_) {}
  return base;
}
function __elvoraWdWrite(nextObj) {
  const f = __elvoraWdDbFile();
  const cur = __elvoraWdRead();
  const out = {
    users: Array.isArray(nextObj && nextObj.users) ? nextObj.users : cur.users,
    loginLogs: Array.isArray(nextObj && nextObj.loginLogs) ? nextObj.loginLogs : cur.loginLogs,
    deposits: Array.isArray(nextObj && nextObj.deposits) ? nextObj.deposits : cur.deposits,
    withdrawals: Array.isArray(nextObj && nextObj.withdrawals) ? nextObj.withdrawals : cur.withdrawals
  };
  fs.mkdirSync(require("path").dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(out, null, 2), "utf8");
  try { if (typeof __writeElvoraDbFull === "function") __writeElvoraDbFull(out); } catch (_) {}
}
function __elvoraWdBind(target) {
  if (!target || typeof target.use !== "function" || target.__elvoraWdBoundV3) return;
  target.__elvoraWdBoundV3 = true;
  target.use((req, res, next) => {
    if (req.path !== "/api/elvora-withdraw" && req.path !== "/api/elvora-admin/withdraw-action") return next();
    if (req.method === "GET" && req.path === "/api/elvora-withdraw") {
      const db = __elvoraWdRead();
      const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
      const uObj = uname ? db.users.find((u) => {
        const a = String((u && u.username) || "").trim().toLowerCase();
        const b = String((u && u.nickname) || "").trim().toLowerCase();
        return a === uname || b === uname;
      }) : null;
      const danaPhone = uObj ? String(uObj.danaPhone || uObj.contact || "").trim() : "";
      const withdrawals = uname ? db.withdrawals.filter((w) => {
        const wu = String((w && w.username) || "").trim().toLowerCase();
        const wn = String((w && w.nickname) || "").trim().toLowerCase();
        return wu === uname || wn === uname;
      }) : db.withdrawals;
      return res.json({ ok: true, danaPhone, withdrawals: withdrawals.slice(0, 50) });
    }
    if (req.method !== "POST") return next();
    let raw = "";
    req.on("data", (ch) => { raw += ch.toString("utf8"); });
    req.on("end", () => {
      let b = {};
      try { b = raw ? JSON.parse(raw) : (req.body || {}); } catch (_) { b = req.body || {}; }
      if (req.path === "/api/elvora-withdraw") {
        const amount = Math.floor(Number(b.amount || 0));
        if (!Number.isFinite(amount) || amount < 10000) {
          return res.status(400).json({ ok: false, message: "Minimal penarikan adalah Rp10.000." });
        }
        const db = __elvoraWdRead();
        const uname = String(b.username || "guest").trim() || "guest";
        const nickname = String(b.nickname || uname).trim() || uname;
        const uLow = uname.toLowerCase();
        const uIdx = db.users.findIndex((u) => {
          const a = String((u && u.username) || "").trim().toLowerCase();
          const bName = String((u && u.nickname) || "").trim().toLowerCase();
          return a === uLow || bName === uLow;
        });
        const uObj = uIdx >= 0 ? db.users[uIdx] : null;
        const danaPhone = String(b.danaPhone || (uObj && (uObj.danaPhone || uObj.contact)) || "").trim();
        if (!danaPhone) {
          return res.status(400).json({ ok: false, message: "Nomor HP / DANA tujuan wajib diisi." });
        }
        if (uObj) {
          if (!uObj.danaPhone) uObj.danaPhone = danaPhone;
          if (!uObj.contact) uObj.contact = danaPhone;
          db.users[uIdx] = uObj;
        }
        const __wdAmt = Math.floor(Number(b.amount || 0));
const __wdBal = uObj ? Number(uObj.balance || 0) : NaN;
if (!uObj || !Number.isFinite(__wdBal) || __wdBal < __wdAmt) {
  return res.status(400).json({ ok: false, message: "Saldo tidak mencukupi (Saldo: Rp" + (Number.isFinite(__wdBal) ? __wdBal : 0).toLocaleString("id-ID") + ")." });
}
const wd = {
          id: "WD-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
          username: uObj ? (uObj.username || uname) : uname,
          nickname: uObj ? (uObj.nickname || nickname) : nickname,
          amount,
          method: String((b && b.method) || "DANA").trim().toUpperCase() || "DANA",
          danaPhone,
          status: "PENDING",
          createdAt: new Date().toISOString()
        };
        db.withdrawals.unshift(wd);
        db.withdrawals = db.withdrawals.slice(0, 200);
        __elvoraWdWrite(db);
        return res.json({ ok: true, withdrawal: wd, danaPhone });
      }
      if (req.path === "/api/elvora-admin/withdraw-action") {
        const wdId = String(b.id || "").trim();
        const action = String(b.action || "").trim().toUpperCase();
        if (!wdId || !["APPROVE", "REJECT"].includes(action)) {
          return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
        }
        const db = __elvoraWdRead();
        const idx = db.withdrawals.findIndex((w) => String(w && w.id) === wdId);
        if (idx < 0) return res.status(404).json({ ok: false, message: "Data penarikan tidak ditemukan." });
        const wd = db.withdrawals[idx];
        if (wd.status !== "PENDING") {
          return res.status(400).json({ ok: false, message: "Penarikan sudah diproses (" + wd.status + ")." });
        }
        if (action === "APPROVE") {
          const uLow = String(wd.username || wd.nickname || "").trim().toLowerCase();
          const uIdx = db.users.findIndex((u) => {
            const a = String((u && u.username) || "").trim().toLowerCase();
            const bName = String((u && u.nickname) || "").trim().toLowerCase();
            return uLow && (a === uLow || bName === uLow);
          });
          if (uIdx >= 0) {
            const curBal = Number(db.users[uIdx].balance || 0);
            const amt = Number(wd.amount || 0);
            if (curBal < amt) {
              return res.status(400).json({ ok: false, message: "Saldo user tidak mencukupi (Saldo: Rp" + curBal.toLocaleString("id-ID") + ")." });
            }
            db.users[uIdx].balance = curBal - amt;
          }
        }
        wd.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
        wd.processedAt = new Date().toISOString();
        db.withdrawals[idx] = wd;
        __elvoraWdWrite(db);
        return res.json({ ok: true, withdrawal: wd });
      }
      next();
    });
  });
}
const __slateCommandCss = `<style id="elvoraSlateFinal">
  :root{--bg:#090d16;--panel:#111827;--panel2:#0f172a;--border:rgba(148,163,184,.18);--text:#f8fafc;--muted:#94a3b8;--sky:#38bdf8;--green:#22c55e;--red:#ef4444;--amber:#f59e0b;}
  html,body{background:var(--bg)!important;color:var(--text)!important;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif!important;margin:0!important;padding:0!important;}
  body{max-width:1160px!important;margin:0 auto!important;padding:18px 14px 60px!important;box-sizing:border-box!important;}
  h1{background:linear-gradient(90deg,#111827,#172554)!important;color:#f8fafc!important;-webkit-text-fill-color:#f8fafc!important;border:1px solid rgba(56,189,248,.28)!important;border-radius:14px!important;padding:15px 18px!important;margin:0 0 16px!important;font-size:20px!important;font-weight:800!important;}
  h2,h3{color:#e2e8f0!important;-webkit-text-fill-color:#e2e8f0!important;font-size:15px!important;font-weight:700!important;margin:22px 0 10px!important;padding-left:10px!important;border-left:3px solid var(--sky)!important;}
  .table-wrap{background:var(--panel)!important;border:1px solid var(--border)!important;border-radius:14px!important;overflow-x:auto!important;margin-bottom:18px!important;box-shadow:0 10px 25px rgba(0,0,0,.35)!important;}
  table{width:100%!important;border-collapse:collapse!important;background:transparent!important;color:var(--text)!important;font-size:12.5px!important;}
  th{background:var(--panel2)!important;color:#cbd5e1!important;font-size:11px!important;text-transform:uppercase!important;letter-spacing:.04em!important;padding:10px 11px!important;border-bottom:1px solid var(--border)!important;text-align:left!important;}
  td{padding:10px 11px!important;border-bottom:1px solid rgba(148,163,184,.1)!important;color:#e2e8f0!important;vertical-align:middle!important;}
  tr:hover td{background:rgba(56,189,248,.05)!important;}
  .badge{display:inline-flex!important;align-items:center!important;padding:3px 9px!important;border-radius:999px!important;font-size:11px!important;font-weight:800!important;background:rgba(245,158,11,.16)!important;color:#fbbf24!important;border:1px solid rgba(245,158,11,.35)!important;}
  .badge.on{background:rgba(34,197,94,.16)!important;color:#4ade80!important;border-color:rgba(34,197,94,.35)!important;}
  .badge.off{background:rgba(239,68,68,.16)!important;color:#f87171!important;border-color:rgba(239,68,68,.35)!important;}
  button,.btn-save,.btn-cancel,.btn-mini{border-radius:8px!important;font-weight:700!important;font-size:12px!important;padding:6px 11px!important;cursor:pointer!important;}
</style>`;
try { if (typeof app !== "undefined") __elvoraWdBind(app); } catch (_) {}
try { if (typeof adminApp !== "undefined") { __elvoraWdBind(adminApp); adminApp.use((req, res, next) => { if (req.method === "GET" && (req.path === "/" || req.path === "/admin-db")) { const orig = res.send.bind(res); res.send = (body) => { if (typeof body === "string" && body.includes("</body>") && !body.includes("elvoraSlateFinal")) { body = body.includes("</head>") ? body.replace("</head>", __slateCommandCss + "\n</head>") : (__slateCommandCss + body); } return orig(body); }; } next(); }); } } catch (_) {}
/* ELVORA_FINAL_WD_ADMIN_END */
/* ELVORA_WD_ROUTE_GUARANTEE_START */
function __registerElvoraWdRoutes(srvApp) {
  if (!srvApp || typeof srvApp.use !== "function" || srvApp.__wdGuaranteed) return;
  srvApp.__wdGuaranteed = true;
  srvApp.use((req, res, next) => {
    if (req.path !== "/api/elvora-withdraw" && req.path !== "/api/elvora-admin/withdraw-action") return next();
    if (req.method === "GET" && req.path === "/api/elvora-withdraw") {
      const db = __wdReadDb();
      const uname = String((req.query && req.query.username) || "").trim().toLowerCase();
      const uObj = uname ? db.users.find((u) => {
        const a = String((u && u.username) || "").trim().toLowerCase();
        const b = String((u && u.nickname) || "").trim().toLowerCase();
        return a === uname || b === uname;
      }) : null;
      const danaPhone = uObj ? String(uObj.danaPhone || uObj.contact || "").trim() : "";
      const list = uname ? db.withdrawals.filter((w) => {
        const wu = String((w && w.username) || "").trim().toLowerCase();
        const wn = String((w && w.nickname) || "").trim().toLowerCase();
        return wu === uname || wn === uname;
      }) : db.withdrawals;
      return res.json({ ok: true, danaPhone, withdrawals: list.slice(0, 50) });
    }
    if (req.method !== "POST") return next();
    let raw = "";
    req.on("data", (c) => { raw += c.toString("utf8"); });
    req.on("end", () => {
      let b = {};
      try { b = raw ? JSON.parse(raw) : (req.body || {}); } catch (_) { b = req.body || {}; }
      if (req.path === "/api/elvora-withdraw") {
        const amount = Math.floor(Number(b.amount || 0));
        if (!Number.isFinite(amount) || amount < 10000) {
          return res.status(400).json({ ok: false, message: "Minimal penarikan adalah Rp10.000." });
        }
        const db = __wdReadDb();
        const uname = String(b.username || "guest").trim() || "guest";
        const nickname = String(b.nickname || uname).trim() || uname;
        const uLow = uname.toLowerCase();
        const uIdx = db.users.findIndex((u) => {
          const a = String((u && u.username) || "").trim().toLowerCase();
          const bName = String((u && u.nickname) || "").trim().toLowerCase();
          return a === uLow || bName === uLow;
        });
        const uObj = uIdx >= 0 ? db.users[uIdx] : null;
        const danaPhone = String(b.danaPhone || (uObj && (uObj.danaPhone || uObj.contact)) || "").trim();
        if (!danaPhone) {
          return res.status(400).json({ ok: false, message: "Nomor HP / DANA tujuan wajib diisi." });
        }
        if (uObj) {
          if (!uObj.danaPhone) uObj.danaPhone = danaPhone;
          if (!uObj.contact) uObj.contact = danaPhone;
          db.users[uIdx] = uObj;
        }
        const __wdAmt = Math.floor(Number(b.amount || 0));
const __wdBal = uObj ? Number(uObj.balance || 0) : NaN;
if (!uObj || !Number.isFinite(__wdBal) || __wdBal < __wdAmt) {
  return res.status(400).json({ ok: false, message: "Saldo tidak mencukupi (Saldo: Rp" + (Number.isFinite(__wdBal) ? __wdBal : 0).toLocaleString("id-ID") + ")." });
}
const wd = {
          id: "WD-" + Date.now().toString().slice(-6) + "-" + Math.floor(100 + Math.random() * 900),
          username: uObj ? (uObj.username || uname) : uname,
          nickname: uObj ? (uObj.nickname || nickname) : nickname,
          amount,
          method: String((b && b.method) || "DANA").trim().toUpperCase() || "DANA",
          danaPhone,
          status: "PENDING",
          createdAt: new Date().toISOString()
        };
        db.withdrawals = [wd].concat(db.withdrawals || []).slice(0, 200);
        __wdWriteDb(db);
        return res.json({ ok: true, withdrawal: wd, danaPhone });
      }
      if (req.path === "/api/elvora-admin/withdraw-action") {
        const wdId = String(b.id || "").trim();
        const action = String(b.action || "").trim().toUpperCase();
        if (!wdId || !["APPROVE", "REJECT"].includes(action)) {
          return res.status(400).json({ ok: false, message: "Parameter id atau action tidak valid." });
        }
        const db = __wdReadDb();
        const idx = db.withdrawals.findIndex((w) => String(w && w.id) === wdId);
        if (idx < 0) return res.status(404).json({ ok: false, message: "Data penarikan tidak ditemukan." });
        const wd = db.withdrawals[idx];
        if (wd.status !== "PENDING") {
          return res.status(400).json({ ok: false, message: "Penarikan sudah diproses (" + wd.status + ")." });
        }
        if (action === "APPROVE") {
          const uLow = String(wd.username || wd.nickname || "").trim().toLowerCase();
          const uIdx = db.users.findIndex((u) => {
            const a = String((u && u.username) || "").trim().toLowerCase();
            const bName = String((u && u.nickname) || "").trim().toLowerCase();
            return uLow && (a === uLow || bName === uLow);
          });
          if (uIdx >= 0) {
            const curBal = Number(db.users[uIdx].balance || 0);
            const amt = Number(wd.amount || 0);
            if (curBal < amt) {
              return res.status(400).json({ ok: false, message: "Saldo user tidak mencukupi (Saldo: Rp" + curBal.toLocaleString("id-ID") + ")." });
            }
            db.users[uIdx].balance = curBal - amt;
          }
        }
        wd.status = action === "APPROVE" ? "APPROVED" : "REJECTED";
        wd.processedAt = new Date().toISOString();
        db.withdrawals[idx] = wd;
        __wdWriteDb(db);
        return res.json({ ok: true, withdrawal: wd });
      }
      next();
    });
  });
}
try { if (typeof app !== "undefined") __registerElvoraWdRoutes(app); } catch (_) {}
try { if (typeof adminApp !== "undefined") __registerElvoraWdRoutes(adminApp); } catch (_) {}
/* ELVORA_WD_ROUTE_GUARANTEE_END */






/* ELVORA_DEL_MAINAPP_START */
(function () {
  if (typeof app === "undefined" || !app || typeof app.post !== "function") return;
  if (app.__elvoraDeleteRouteV3) return;
  app.__elvoraDeleteRouteV3 = true;

  const fsM = require("fs");
  const pathM = require("path");
  const dbPath = (typeof __elvoraDbFile !== "undefined" && __elvoraDbFile)
    ? __elvoraDbFile
    : pathM.join(__dirname, "data", "elvora-db.json");

  function sameId(item, targetId) {
    if (!item || typeof item !== "object") return false;
    const keys = ["id", "depId", "depositId", "wdId", "code", "trxId", "referenceId"];
    return keys.some((k) => String(item[k] || "").trim() === targetId);
  }

  function parseBody(req) {
    return new Promise((resolve) => {
      if (req.body && typeof req.body === "object" && Object.keys(req.body).length > 0) {
        return resolve(req.body);
      }
      let buf = "";
      req.on("data", (ch) => { buf += ch; });
      req.on("end", () => {
        try { resolve(JSON.parse(buf || "{}")); } catch (_) { resolve({}); }
      });
      req.on("error", () => resolve({}));
    });
  }

  app.post("/api/elvora-admin/delete-item", async function (req, res) {
    try {
      const body = await parseBody(req);
      const kind = String((body && body.kind) || "").toUpperCase();
      const id = String((body && body.id) || "").trim();
      if (!id) return res.status(400).json({ ok: false, message: "ID kosong" });

      if (!fsM.existsSync(dbPath)) {
        return res.status(404).json({ ok: false, message: "File data/elvora-db.json belum ada" });
      }

      const raw = JSON.parse(fsM.readFileSync(dbPath, "utf8") || "{}");
      if (!raw || typeof raw !== "object") {
        return res.status(500).json({ ok: false, message: "Format DB tidak valid" });
      }

      let removed = 0;

      if ((kind === "DEPO" || kind === "DEPOSIT" || !kind) && Array.isArray(raw.deposits)) {
        const beforeD = raw.deposits.length;
        raw.deposits = raw.deposits.filter((d) => !sameId(d, id));
        removed += (beforeD - raw.deposits.length);
      }

      if ((kind === "WD" || kind === "WITHDRAW" || !kind) && Array.isArray(raw.withdrawals)) {
        const beforeW = raw.withdrawals.length;
        raw.withdrawals = raw.withdrawals.filter((w) => !sameId(w, id));
        removed += (beforeW - raw.withdrawals.length);
      }

      if (removed > 0) {
        fsM.mkdirSync(pathM.dirname(dbPath), { recursive: true });
        fsM.writeFileSync(dbPath, JSON.stringify(raw, null, 2), "utf8");
      }

      return res.json({ ok: true, id: id, removed: removed });
    } catch (e) {
      return res.status(500).json({ ok: false, message: e && e.message ? e.message : "Gagal hapus" });
    }
  });
})();
/* ELVORA_DEL_MAINAPP_END */

/* ELVORA_ADMIN_WD_LABEL_FIX */
app.use((req, res, next) => {
  const port = Number((req.socket && req.socket.localPort) || (req.app && req.app.get && req.app.get("port")) || 0);
  if (port !== 3001 && !/admin/i.test(String(req.headers.host || ""))) return next();
  const origSend = res.send.bind(res);
  res.send = function (body) {
    if (typeof body === "string" && body.includes("<html")) {
      const fixScript = "<script>(function(){function run(){document.querySelectorAll(\"*\").forEach(function(el){if(el.children&&el.children.length)return;var t=String(el.textContent||\"\");if(/Antrean Penarikan DANA/i.test(t))el.textContent=t.replace(/Antrean Penarikan DANA/gi,\"Antrean Penarikan\");if(/TUJUAN TRANSFER \\(NO\\. DANA\\)/i.test(t))el.textContent=t.replace(/TUJUAN TRANSFER \\(NO\\. DANA\\)/gi,\"TUJUAN TRANSFER\");});}setInterval(run,600);if(document.readyState===\"loading\"){document.addEventListener(\"DOMContentLoaded\",run);}else{run();}})();</script>";
      body = body.includes("</body>") ? body.replace("</body>", fixScript + "</body>") : (body + fixScript);
    }
    return origSend(body);
  };
  next();
});












try { if (typeof global.__elvoraAttachEarlyChat === "function") { if (typeof adminApp !== "undefined") global.__elvoraAttachEarlyChat(adminApp, 3001); if (typeof app !== "undefined") global.__elvoraAttachEarlyChat(app, 3000); } } catch (_) {}
app.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`Web AI Belajar jalan di: http://localhost:${PORT}`);
  console.log(`========================================\n`);
});

/* ELVORA_ENSURE_3_PORTS_START */
(function () {
  setTimeout(function () {
    try {
      var pMain = Number(process.env.PORT || 3000);
      if (typeof app !== "undefined" && app && typeof app.listen === "function" && (!app._server || !app._server.listening)) {
        app._server = app.listen(pMain, function () { console.log("[3-PORTS] 3000 aktif: http://localhost:" + pMain); });
      }
    } catch (_) {}
    try {
      var pAdm = Number(process.env.ADMIN_PORT || 3001);
      if (typeof adminApp !== "undefined" && adminApp && typeof adminApp.listen === "function" && (!adminApp._server || !adminApp._server.listening)) {
        adminApp._server = adminApp.listen(pAdm, function () { console.log("[3-PORTS] 3001 aktif: http://localhost:" + pAdm); });
      }
    } catch (_) {}
  }, 800);
})();
/* ELVORA_ENSURE_3_PORTS_END */

/* ELVORA_ENSURE_3002_START */
(function () {
  try {
    if (global.__elvora3002Started) return;
    global.__elvora3002Started = true;
    var ex3002 = require("express");
    var a3002 = ex3002();
a3002.use((req, res, next) => __elvoraIsProxy(req) ? res.status(403).json({ error: "Akses khusus admin lokal" }) : next());
    var p3002 = Number(process.env.CHAT_ADMIN_PORT || 3002);
    var WA_HTML = "<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\"><title>Elvora WhatsApp CS Admin</title><style>*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{margin:0;padding:0;height:100%;background:#0b141a;color:#e9edef;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,Helvetica,Arial,sans-serif;overflow:hidden}.app{max-width:680px;height:100dvh;margin:0 auto;display:flex;flex-direction:column;background:#111b21;border-left:1px solid #222e35;border-right:1px solid #222e35}.list-view{display:flex;flex-direction:column;height:100%}.wa-top{background:#202c33;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #222e35}.wa-brand{font-size:19px;font-weight:700;color:#e9edef;letter-spacing:-.2px}.wa-pill{font-size:11px;font-weight:700;color:#00a884;background:rgba(0,168,132,.14);border:1px solid rgba(0,168,132,.4);padding:3px 9px;border-radius:999px}.search-wrap{padding:8px 12px;background:#111b21;border-bottom:1px solid #202c33}.search-box{display:flex;align-items:center;gap:8px;background:#202c33;border-radius:10px;padding:7px 12px}.search-box input{flex:1;background:transparent;border:0;outline:none;color:#e9edef;font-size:13.5px}.search-box input::placeholder{color:#8696a0}.chat-list{flex:1;overflow-y:auto;background:#111b21}.chat-item{width:100%;border:0;background:transparent;color:#e9edef;display:flex;align-items:center;gap:12px;padding:11px 16px;cursor:pointer;text-align:left;transition:background .15s}.chat-item:hover,.chat-item:active{background:#202c33}.av{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:17px;color:#fff;flex-shrink:0}.ci-body{flex:1;min-width:0;border-bottom:1px solid #202c33;padding-bottom:11px;margin-bottom:-11px}.ci-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:3px}.ci-name{font-size:15.5px;font-weight:600;color:#e9edef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ci-time{font-size:11.5px;color:#8696a0;flex-shrink:0}.ci-time.unread{color:#00a884;font-weight:600}.ci-bot{display:flex;align-items:center;justify-content:space-between;gap:8px}.ci-prev{font-size:13px;color:#8696a0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}.ci-prev.unread{color:#d1d7db;font-weight:500}.ticks{color:#53bdeb;font-size:12px;margin-right:3px;font-weight:700}.badge-unread{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:#00a884;color:#111b21;font-size:11.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}.empty-state{padding:48px 20px;text-align:center;color:#8696a0;font-size:13.5px}.room-view{display:none;flex-direction:column;height:100%;background:#0b141a}.room-hdr{background:#202c33;padding:9px 12px;display:flex;align-items:center;gap:10px;border-bottom:1px solid #222e35;z-index:2}.back-btn{background:transparent;border:0;color:#e9edef;font-size:20px;padding:4px 6px;cursor:pointer;display:flex;align-items:center;border-radius:50%}.back-btn:active{background:rgba(255,255,255,.08)}.room-av{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;color:#fff;flex-shrink:0}.room-info{flex:1;min-width:0}.room-name{font-size:15.5px;font-weight:600;color:#e9edef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wall{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:4px;background-color:#0b141a;background-image:radial-gradient(rgba(255,255,255,.03) 1px,transparent 0);background-size:18px 18px}.day-chip{align-self:center;background:#182229;color:#8696a0;font-size:11.5px;padding:5px 12px;border-radius:8px;margin:6px 0 10px;box-shadow:0 1px 1px rgba(0,0,0,.25)}.msg-row{display:flex;flex-direction:column;max-width:80%;margin-bottom:2px}.msg-row.in{align-self:flex-start}.msg-row.out{align-self:flex-end}.bubble{padding:7px 10px 6px;border-radius:9px;font-size:14px;line-height:1.38;word-break:break-word;position:relative;box-shadow:0 1px 1px rgba(0,0,0,.22)}.msg-row.in .bubble{background:#202c33;color:#e9edef;border-top-left-radius:2px}.msg-row.out .bubble{background:#005c4b;color:#e9edef;border-top-right-radius:2px}.b-sender{font-size:11.5px;font-weight:700;color:#00a884;margin-bottom:2px}.b-meta{float:right;margin:5px 0 -2px 10px;font-size:10.5px;color:rgba(233,237,239,.65);display:inline-flex;align-items:center;gap:3px}.b-ticks{color:#53bdeb;font-weight:700;font-size:11.5px}.composer{background:#202c33;padding:8px 10px;display:flex;align-items:center;gap:8px;border-top:1px solid #222e35}.comp-inp{flex:1;background:#2a3942;border:0;outline:none;color:#e9edef;font-size:14.5px;padding:10px 15px;border-radius:24px}.comp-inp::placeholder{color:#8696a0}.send-fab{width:42px;height:42px;border-radius:50%;border:0;background:#00a884;color:#111b21;font-size:17px;font-weight:800;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}.send-fab:active{transform:scale(.95)}.err-bar{display:none;background:#3b1818;color:#fca5a5;font-size:12px;padding:6px 12px;text-align:center}</style></head><body><div class=\"app\">  <div class=\"err-bar\" id=\"errBar\"></div>  <div class=\"list-view\" id=\"listView\">    <div class=\"wa-top\"><span class=\"wa-brand\">Elvora CS</span><span class=\"wa-pill\">WhatsApp Admin • 3002</span></div>    <div class=\"search-wrap\"><div class=\"search-box\"><span style=\"color:#8696a0\">🔍</span><input id=\"searchInp\" type=\"text\" placeholder=\"Cari pemain atau pesan...\"></div></div>    <div class=\"chat-list\" id=\"chatList\"><div class=\"empty-state\">Memuat obrolan...</div></div>  </div>  <div class=\"room-view\" id=\"roomView\">    <div class=\"room-hdr\">      <button type=\"button\" class=\"back-btn\" id=\"backBtn\" aria-label=\"Kembali\">←</button>      <div class=\"room-av\" id=\"roomAv\">P</div>      <div class=\"room-info\"><div class=\"room-name\" id=\"roomName\">Pemain</div></div>    </div>    <div class=\"wall\" id=\"wallBox\"></div>    <div class=\"composer\">      <input class=\"comp-inp\" id=\"repInp\" type=\"text\" placeholder=\"Ketik pesan\">      <button type=\"button\" class=\"send-fab\" id=\"repBtn\" aria-label=\"Kirim\">➤</button>    </div>  </div></div><script>(function(){  var all = [], cur = \"\", qFilter = \"\", lastCount = 0;  var READ_KEY = \"elvora_wa_admin_read_v1\";  function getReadMap(){ try { return JSON.parse(localStorage.getItem(READ_KEY) || \"{}\") || {}; } catch(_){ return {}; } }  function setReadMap(m){ try { localStorage.setItem(READ_KEY, JSON.stringify(m)); } catch(_){} }  function esc(s){ return String(s||\"\").replace(/&/g,\"&amp;\").replace(/</g,\"&lt;\").replace(/>/g,\"&gt;\"); }  function uName(m){ var u = (m && m.username) ? String(m.username).trim() : \"\"; return u || \"Pemain\"; }  function avColor(name){    var cols = [\"#00a884\",\"#0284c7\",\"#7c3aed\",\"#db2777\",\"#d97706\",\"#059669\",\"#2563eb\"];    var h = 0, s = String(name||\"P\");    for (var i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i)) >>> 0;    return cols[h % cols.length];  }  function fmtTime(iso){    try {      var d = iso ? new Date(iso) : new Date();      if (isNaN(d.getTime())) return \"\";      return String(d.getHours()).padStart(2,\"0\") + \":\" + String(d.getMinutes()).padStart(2,\"0\");    } catch(_){ return \"\"; }  }  function msgTs(m){    if (!m) return 0;    var t = m.createdAt ? Date.parse(m.createdAt) : NaN;    if (!isNaN(t)) return t;    var idM = String(m.id||\"\").match(/CHT-(\\d+)/);    return idM ? Number(idM[1]) : 0;  }  function markRead(user, msgs){    if (!user) return;    var rm = getReadMap();    var maxT = Date.now();    for (var i=0;i<msgs.length;i++){      var u = uName(msgs[i]);      if (u.toLowerCase() === user.toLowerCase()){        var mt = msgTs(msgs[i]);        if (mt > maxT) maxT = mt;      }    }    rm[user.toLowerCase()] = maxT;    setReadMap(rm);  }  function showErr(txt){    var el = document.getElementById(\"errBar\"); if (!el) return;    if (!txt){ el.style.display = \"none\"; el.textContent = \"\"; return; }    el.style.display = \"block\"; el.textContent = txt;  }  function buildThreads(){    var map = {}, ord = [], rm = getReadMap();    for (var i=0;i<all.length;i++){      var m = all[i]; if (!m) continue;      var s = String(m.sender||\"USER\").toUpperCase();      var u = uName(m);      if (s === \"ADMIN\" && (!m.username || u === \"Pemain\")) u = \"Umum\";      if (!map[u]){ map[u] = []; ord.push(u); }      map[u].push(m);    }    var out = [];    for (var j=ord.length-1;j>=0;j--){      var k = ord[j], arr = map[k], last = arr[arr.length-1];      var lastRead = Number(rm[k.toLowerCase()] || 0);      var unread = 0;      for (var x=0;x<arr.length;x++){        var it = arr[x];        if (String(it.sender||\"USER\").toUpperCase() !== \"ADMIN\" && msgTs(it) > lastRead) unread++;      }      if (cur && cur.toLowerCase() === k.toLowerCase()) unread = 0;      out.push({ user: k, msgs: arr, last: last, unread: unread });    }    return out;  }  function render(){    var lv = document.getElementById(\"listView\"), rv = document.getElementById(\"roomView\");    if (!lv || !rv) return;    if (!cur){      rv.style.display = \"none\"; lv.style.display = \"flex\";      var listEl = document.getElementById(\"chatList\");      var ts = buildThreads();      if (qFilter){        var q = qFilter.toLowerCase();        ts = ts.filter(function(t){ return t.user.toLowerCase().indexOf(q) !== -1 || (t.last && String(t.last.text||\"\").toLowerCase().indexOf(q) !== -1); });      }      if (!ts.length){        listEl.innerHTML = \"<div class=\\\"empty-state\\\">Belum ada obrolan dari pemain.</div>\";        return;      }      var h = \"\";      for (var i=0;i<ts.length;i++){        var t = ts[i], isA = t.last && String(t.last.sender||\"\").toUpperCase() === \"ADMIN\";        var tm = t.last ? fmtTime(t.last.createdAt) : \"\";        var ini = esc(t.user.charAt(0).toUpperCase());        h += \"<button type=\\\"button\\\" class=\\\"chat-item\\\" data-u=\\\"\" + esc(t.user) + \"\\\">\";        h += \"<div class=\\\"av\\\" style=\\\"background:\" + avColor(t.user) + \"\\\">\" + ini + \"</div>\";        h += \"<div class=\\\"ci-body\\\"><div class=\\\"ci-top\\\"><span class=\\\"ci-name\\\">\" + esc(t.user) + \"</span><span class=\\\"ci-time \" + (t.unread>0?\"unread\":\"\") + \"\\\">\" + tm + \"</span></div>\";        h += \"<div class=\\\"ci-bot\\\"><span class=\\\"ci-prev \" + (t.unread>0?\"unread\":\"\") + \"\\\">\" + (isA ? \"<span class=\\\"ticks\\\">✓✓</span>\" : \"\") + esc(t.last && t.last.text || \"\") + \"</span>\";        if (t.unread > 0) h += \"<span class=\\\"badge-unread\\\">\" + t.unread + \"</span>\";        h += \"</div></div></button>\";      }      listEl.innerHTML = h;    } else {      lv.style.display = \"none\"; rv.style.display = \"flex\";      document.getElementById(\"roomName\").textContent = cur;      var rav = document.getElementById(\"roomAv\");      rav.textContent = cur.charAt(0).toUpperCase();      rav.style.background = avColor(cur);      var sub = [];      for (var k=0;k<all.length;k++){        var m = all[k]; if (!m) continue;        var u = uName(m), s = String(m.sender||\"USER\").toUpperCase();        if (u.toLowerCase() === cur.toLowerCase() || (s === \"ADMIN\" && (u === \"Umum\" || u === \"Pemain\"))) sub.push(m);      }      markRead(cur, sub);      var wb = document.getElementById(\"wallBox\");      var wasBottom = (wb.scrollHeight - wb.scrollTop - wb.clientHeight) < 60;      var html = \"<div class=\\\"day-chip\\\">Hari Ini</div>\";      if (!sub.length){        html += \"<div class=\\\"empty-state\\\">Mulai percakapan dengan \" + esc(cur) + \"</div>\";      } else {        for (var n=0;n<sub.length;n++){          var it = sub[n], isOut = String(it.sender||\"USER\").toUpperCase() === \"ADMIN\";          html += \"<div class=\\\"msg-row \" + (isOut ? \"out\" : \"in\") + \"\\\"><div class=\\\"bubble\\\">\";          if (!isOut) html += \"<div class=\\\"b-sender\\\">\" + esc(uName(it)) + \"</div>\";          html += \"<span>\" + esc(it.text || \"\") + \"</span>\";          html += \"<span class=\\\"b-meta\\\">\" + fmtTime(it.createdAt) + (isOut ? \" <span class=\\\"b-ticks\\\">✓✓</span>\" : \"\") + \"</span>\";          html += \"</div></div>\";        }      }      wb.innerHTML = html;      if (wasBottom || sub.length !== lastCount) wb.scrollTop = wb.scrollHeight;      lastCount = sub.length;    }  }  function poll(){    fetch(\"/api/elvora-wd-chat?_t=\" + Date.now(), { cache: \"no-store\" })      .then(function(r){ if (!r.ok) throw new Error(\"HTTP \" + r.status); return r.json(); })      .then(function(j){ if (j && Array.isArray(j.messages)){ showErr(\"\"); all = j.messages; render(); } })      .catch(function(e){ showErr(\"Koneksi terputus: \" + (e && e.message ? e.message : \"\")); });  }  function send(){    if (!cur) return;    var inp = document.getElementById(\"repInp\");    var txt = inp && inp.value ? String(inp.value).trim() : \"\";    if (!txt) return;    inp.value = \"\";    all.push({ id: \"CHT-\" + Date.now(), sender: \"ADMIN\", username: cur, text: txt, createdAt: new Date().toISOString() });    markRead(cur, all);    render();    fetch(\"/api/elvora-wd-chat\", {      method: \"POST\", headers: { \"Content-Type\": \"application/json\" },      body: JSON.stringify({ sender: \"ADMIN\", username: cur, message: txt })    }).then(function(){ poll(); }).catch(function(e){ showErr(\"Gagal kirim: \" + e.message); });  }  document.addEventListener(\"click\", function(e){    var t = e && e.target; if (!t) return;    if (t.id === \"backBtn\" || (t.closest && t.closest(\"#backBtn\"))){ cur = \"\"; render(); return; }    if (t.id === \"repBtn\" || (t.closest && t.closest(\"#repBtn\"))){ send(); return; }    var row = t.closest ? t.closest(\"[data-u]\") : null;    if (row){ cur = row.getAttribute(\"data-u\") || \"\"; lastCount = 0; markRead(cur, all); render(); }  });  document.addEventListener(\"input\", function(e){    if (!e || !e.target) return;    if (e.target.id === \"searchInp\"){ qFilter = e.target.value || \"\"; render(); }  });  document.addEventListener(\"keydown\", function(e){    if (e && e.target && e.target.id === \"repInp\" && e.key === \"Enter\"){ e.preventDefault(); send(); }  });  setInterval(poll, 1200);  poll();})();</script></body></html>";
    a3002.get(["/", "/chat"], function (req, res) {
      res.setHeader("Cache-Control", "no-store");
      return res.type("html").send(WA_HTML);
    });
    if (typeof global.__elvoraAttachEarlyChat === "function") {
      global.__elvoraAttachEarlyChat(a3002, p3002);
    }
    a3002._server = a3002.listen(p3002, function () {
      console.log("Live Chat Admin jalan di: http://localhost:" + p3002);
    });
    a3002._server.on("error", function (err) {
      console.error("[3002-ERR]", err && err.message ? err.message : err);
    });
  } catch (err) {
    console.error("[3002-INIT-ERR]", err && err.message ? err.message : err);
  }
})();
/* ELVORA_ENSURE_3002_END */















// __elvoraSharedDirectorBridge
if (!global.__elvoraDirectorState) {
  global.__elvoraDirectorState = {
    mode: 'auto_cycle',
    lowStreakCount: 3,
    cycleTargetX: 3.0,
    cycleHighRand: false,
    targetX: 10.0,
    roundCounter: 0,
    forceCrashSeq: 0
  };
}
if (typeof app !== 'undefined' && app && typeof app.all === 'function') {
  app.all(['/api/game-director', '/api/spaceman-control'], (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method === 'POST' && req.body && typeof req.body === 'object') {
      const b = req.body;
      if (b.nextRoundTick) {
        global.__elvoraDirectorState.roundCounter = (Number(global.__elvoraDirectorState.roundCounter) || 0) + 1;
      } else if (b.forceCrash) {
        global.__elvoraDirectorState.forceCrashSeq = (Number(global.__elvoraDirectorState.forceCrashSeq) || 0) + 1;
      } else {
        Object.assign(global.__elvoraDirectorState, b);
      }
    }
    return res.json({ ok: true, director: global.__elvoraDirectorState });
  });
}

/* ELVORA_GAME_DIRECTOR_3003_START */
(function () {
  const httpMod = require("http");
  const port3003 = Number(process.env.DIRECTOR_PORT || 3003);

  if (!global.__elvoraDirectorState) {
    global.__elvoraDirectorState = {
      mode: "auto_cycle",
      lowStreakCount: 3,
      cycleTargetX: 3.0,
      cycleHighRand: false,
      targetX: 10.0,
      roundCounter: 0,
      forceCrashSeq: 0,
      updatedAt: Date.now()
    };
  }

  function applyDirectorUpdate(body) {
    if (!body || typeof body !== "object") return;
    const validModes = ["auto_cycle", "win_safe", "lose_crash", "custom_x", "random"];
    if (body.mode && validModes.includes(String(body.mode))) {
      global.__elvoraDirectorState.mode = String(body.mode);
    }
    if (body.lowStreakCount !== undefined && !isNaN(Number(body.lowStreakCount))) {
      global.__elvoraDirectorState.lowStreakCount = Math.max(1, Math.min(25, Math.round(Number(body.lowStreakCount))));
    }
    if (body.cycleTargetX !== undefined && !isNaN(Number(body.cycleTargetX))) {
      global.__elvoraDirectorState.cycleTargetX = Math.max(1.05, Math.min(5000, Number(body.cycleTargetX)));
    }
    if (typeof body.cycleHighRand === "boolean") {
      global.__elvoraDirectorState.cycleHighRand = body.cycleHighRand;
    }
    if (body.targetX !== undefined && !isNaN(Number(body.targetX))) {
      global.__elvoraDirectorState.targetX = Math.max(1.01, Math.min(5000, Number(body.targetX)));
    }
    if (body.forceCrashNow) {
      global.__elvoraDirectorState.forceCrashSeq = Number(global.__elvoraDirectorState.forceCrashSeq || 0) + 1;
    }
    if (body.nextRoundTick) {
      global.__elvoraDirectorState.roundCounter = Number(global.__elvoraDirectorState.roundCounter || 0) + 1;
    }
    global.__elvoraDirectorState.updatedAt = Date.now();
  }

  function handleDirectorApi(req, res) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      return res.end();
    }

    if (req.method === "POST") {
      let raw = "";
      req.on("data", (ch) => { raw += ch; });
      req.on("end", () => {
        try { applyDirectorUpdate(JSON.parse(raw || "{}")); } catch (_) {}
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, director: global.__elvoraDirectorState }));
      });
      return true;
    }

    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, director: global.__elvoraDirectorState }));
    return true;
  }

  if (typeof app !== "undefined" && typeof app.use === "function") {
    app.use((req, res, next) => {
      if (req.path === "/api/game-director" || req.path === "/api/spaceman-control") {
        return handleDirectorApi(req, res);
      }
      next();
    });
  }

  const directorHtml = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Kontrol Spaceman — Port 3003</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 14px;
    min-height: 100vh;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #0d071d;
    color: #f8fafc;
  }
  .box {
    max-width: 580px;
    margin: 0 auto;
    background: #1a0f3b;
    border: 1px solid rgba(192, 132, 252, 0.36);
    border-radius: 14px;
    padding: 16px;
  }
  h1 { margin: 0 0 4px; font-size: 1.12rem; color: #f3e8ff; }
  .sub { margin: 0 0 14px; font-size: 0.78rem; color: #c4b5fd; }
  .card {
    background: #110929;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 10px;
    padding: 11px 12px;
    margin-bottom: 10px;
  }
  .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  label { display: block; font-size: 0.78rem; font-weight: 700; color: #e9d5ff; margin-bottom: 6px; }
  select, input[type="number"] {
    width: 100%;
    padding: 9px 10px;
    border-radius: 8px;
    border: 1px solid #6d28d9;
    background: #23134d;
    color: #ffffff;
    font-size: 0.82rem;
    font-weight: 700;
  }
  .chk { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 0.76rem; color: #ddd6fe; }
  .btns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  button {
    padding: 11px 12px;
    border: none;
    border-radius: 9px;
    font-size: 0.85rem;
    font-weight: 800;
    color: #fff;
    cursor: pointer;
  }
  .b-save { background: #7c3aed; }
  .b-crash { background: #dc2626; }
  .b-slot { grid-column: 1 / -1; background: #059669; }
  .status-box {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 9px;
    background: #2b165e;
    border: 1px solid rgba(250, 204, 21, 0.35);
    color: #fde047;
    font-size: 0.8rem;
    font-weight: 700;
  }
  .toast-msg {
    margin-top: 8px;
    min-height: 20px;
    font-size: 0.8rem;
    font-weight: 800;
    color: #86efac;
  }
</style>
</head>
<body>
  <div class="box">
    <h1>🚀 Kontrol Alur &amp; Nabrak Spaceman (3003)</h1>
    <p class="sub">Atur pola otomatis beruntun atau kendali langsung menang / nabrak / target X</p>

    <div class="card">
      <label for="modeSel">Mode Kontrol</label>
      <select id="modeSel">
        <option value="auto_cycle">Pola Otomatis (Nabrak Awal Lalu Target X)</option>
        <option value="win_safe">Fokus Menang / Anti Nabrak Cepat (50x - 100x)</option>
        <option value="lose_crash">Paksa Kalah / Cepat Nabrak (1,05x - 1,35x)</option>
        <option value="custom_x">Target X Manual Langsung</option>
        <option value="random">Acak Normal</option>
      </select>
    </div>

    <div class="card">
      <div class="row2">
        <div>
          <label for="lowCount">Ronde Nabrak Awal</label>
          <input id="lowCount" type="number" min="1" max="25" step="1" value="3" />
        </div>
        <div>
          <label for="cycleTarget">Target X Puncak</label>
          <input id="cycleTarget" type="number" min="1.05" max="5000" step="0.1" value="3.0" />
        </div>
      </div>
      <label class="chk">
        <input id="highRand" type="checkbox" />
        <span>Ronde puncak acak lebih tinggi (Target X s/d 35x)</span>
      </label>
    </div>

    <div class="card">
      <label for="manualX">Target X Manual (mode Target X Manual)</label>
      <input id="manualX" type="number" min="1.01" max="5000" step="0.1" value="10.0" />
    </div>

    <div class="btns">
      <button type="button" class="b-save" id="btnSave">Simpan &amp; Terapkan</button>
      <button type="button" class="b-crash" id="btnCrash">💥 Nabrak Sekarang</button>
      <button type="button" class="b-slot" id="btnSlot">Buka Elvora Slot (3000)</button>
    </div>

    <div class="status-box" id="statusBox">Memuat status...</div>
    <div class="toast-msg" id="toastMsg"></div>
  </div>

<script>
(function () {
  const modeSel = document.getElementById("modeSel");
  const lowCount = document.getElementById("lowCount");
  const cycleTarget = document.getElementById("cycleTarget");
  const highRand = document.getElementById("highRand");
  const manualX = document.getElementById("manualX");
  const statusBox = document.getElementById("statusBox");
  const toastMsg = document.getElementById("toastMsg");
  let toastTimer = null;
  let editing = false;

  function showMsg(txt) {
    toastMsg.textContent = txt;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastMsg.textContent = ""; }, 5000);
  }

  [modeSel, lowCount, cycleTarget, highRand, manualX].forEach((el) => {
    el.addEventListener("pointerdown", () => { editing = true; });
    el.addEventListener("focus", () => { editing = true; });
    el.addEventListener("change", () => { setTimeout(() => { editing = false; }, 450); });
    el.addEventListener("blur", () => { setTimeout(() => { editing = false; }, 250); });
  });

  function renderState(d) {
    if (!d) return;
    if (!editing) {
      modeSel.value = d.mode || "auto_cycle";
      lowCount.value = d.lowStreakCount || 3;
      cycleTarget.value = d.cycleTargetX || 3.0;
      highRand.checked = !!d.cycleHighRand;
      manualX.value = d.targetX || 10.0;
    }
    if (d.mode === "auto_cycle") {
      const n = Number(d.lowStreakCount || 3);
      const step = (Number(d.roundCounter || 0) % (n + 1)) + 1;
      statusBox.textContent = "Aktif: Pola Otomatis (" + n + "x nabrak awal -> lalu " + Number(d.cycleTargetX || 3).toFixed(2) + "x) · Ronde " + step + "/" + (n + 1);
    } else if (d.mode === "win_safe") {
      statusBox.textContent = "Aktif: Fokus Menang / Anti Nabrak Cepat (50x - 100x)";
    } else if (d.mode === "lose_crash") {
      statusBox.textContent = "Aktif: Paksa Kalah / Cepat Nabrak (1,05x - 1,35x)";
    } else if (d.mode === "custom_x") {
      statusBox.textContent = "Aktif: Target X Manual (" + Number(d.targetX || 10).toFixed(2) + "x)";
    } else {
      statusBox.textContent = "Aktif: Acak Normal";
    }
  }

  function loadState() {
    fetch("/api/game-director", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (j && j.director) renderState(j.director); })
      .catch(() => {});
  }

  document.getElementById("btnSave").addEventListener("click", function () {
    editing = false;
    fetch("/api/game-director", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: modeSel.value,
        lowStreakCount: Number(lowCount.value) || 3,
        cycleTargetX: Number(cycleTarget.value) || 3.0,
        cycleHighRand: !!highRand.checked,
        targetX: Number(manualX.value) || 10.0
      })
    })
      .then((r) => r.json())
      .then((j) => {
        if (j && j.director) renderState(j.director);
        showMsg("✓ Aturan diterapkan ke game!");
      });
  });

  document.getElementById("btnCrash").addEventListener("click", function () {
    fetch("/api/game-director", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceCrashNow: true })
    })
      .then((r) => r.json())
      .then(() => {
        showMsg("💥 Perintah nabrak langsung dikirim!");
      });
  });

  document.getElementById("btnSlot").addEventListener("click", function () {
    window.location.href = "http://localhost:3000";
  });

  loadState();
  setInterval(loadState, 1800);
})();
</script>
</body>
</html>`;

  if (!global.__elvora3003Server) {
    global.__elvora3003Server = true;
    const srv3003 = httpMod.createServer((req, res) => {
      const p = (req.url || "/").split("?")[0];
      if (p === "/api/game-director" || p === "/api/spaceman-control") {
        return handleDirectorApi(req, res);
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(directorHtml);
    });
    srv3003.on("error", (err) => console.error("Port 3003:", err.message));
    srv3003.listen(port3003, "0.0.0.0", () => {
      console.log("Kontrol Spaceman 3003 aktif di http://localhost:" + port3003);
    });
  }
})();
/* ELVORA_GAME_DIRECTOR_3003_END */

