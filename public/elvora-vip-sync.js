/* ELVORA_VIP_SYNC_PER_ACCOUNT_V7 */
(function () {
  window.__elvoraVipSyncPerAccountV7 = true;

  var LT = String.fromCharCode(60);
  var GT = String.fromCharCode(62);
  function tag(name, attrs, body) {
    var a = attrs ? " " + attrs : "";
    return LT + name + a + GT + (body || "") + LT + "/" + name + GT;
  }

  var VIP_THRESHOLDS = [
    0, 10000, 25000, 50000, 100000, 200000,
    350000, 500000, 750000, 1000000, 1500000, 2000000,
    3000000, 4500000, 6500000, 9000000, 12500000, 17000000
  ];

  var USER_KEYS = ["elvora_username", "elvora_user_nickname", "elvora_active_user"];
  var activeTier = null;
  var inspectedLevel = null;
  var cachedState = null;
  var lastAccount = "";

  function norm(v) {
    return String(v || "").trim().toLowerCase();
  }

  function fmtRp(n) {
    var num = Math.max(0, Math.floor(Number(n) || 0));
    return "Rp" + num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function fmtK(n) {
    var val = Math.max(0, Number(n) || 0) / 1000;
    return val.toFixed(2).replace(".", ",") + "K";
  }

  function getActiveAccount() {
    try {
      if (window.currentUser) {
        var u0 = String(window.currentUser.username || window.currentUser.nickname || window.currentUser.name || "").trim();
        if (u0 && !/^(tamu|guest)$/i.test(u0)) return u0;
      }
    } catch (_) {}
    for (var i = 0; i < USER_KEYS.length; i++) {
      try {
        var v = String(localStorage.getItem(USER_KEYS[i]) || "").trim();
        if (v && !/^(tamu|guest)$/i.test(v)) return v;
      } catch (_) {}
    }
    try {
      var chip = document.querySelector(".elvora-mw-av-chip");
      if (chip) {
        var raw = (chip.textContent || "").replace(/^[^\w@]+/, "").trim();
        if (raw && !/^(tamu|guest)$/i.test(raw)) return raw;
      }
    } catch (_) {}
    return "";
  }

  function evaluateVip(isGuest, totalTopup, acctName) {
    if (isGuest) {
      return {
        isGuest: true,
        account: "Tamu",
        level: 0,
        tier: "Perunggu VIP",
        totalTopup: 0,
        nextTarget: 10000,
        pct: 0
      };
    }
    var amt = Math.max(0, Math.floor(Number(totalTopup) || 0));
    var lvl = 1;
    for (var i = 0; i < VIP_THRESHOLDS.length; i++) {
      if (amt >= VIP_THRESHOLDS[i]) lvl = i + 1;
    }
    var tier = lvl <= 6 ? "Perunggu VIP" : (lvl <= 12 ? "Perak VIP" : "Emas VIP");
    var prevTarget = VIP_THRESHOLDS[Math.max(0, lvl - 1)] || 0;
    var nextTarget = lvl < 18 ? (VIP_THRESHOLDS[lvl] || 17000000) : (VIP_THRESHOLDS[17] || 17000000);
    var span = Math.max(1, nextTarget - prevTarget);
    var pct = lvl >= 18 ? 100 : Math.max(0, Math.min(100, Math.round(((amt - prevTarget) / span) * 100)));
    return {
      isGuest: false,
      account: acctName || "User",
      level: lvl,
      tier: tier,
      totalTopup: amt,
      nextTarget: nextTarget,
      pct: pct
    };
  }

  function tierLevels(tier) {
    if (tier === "Perak VIP") return [7, 8, 9, 10, 11, 12];
    if (tier === "Emas VIP") return [13, 14, 15, 16, 17, 18];
    return [1, 2, 3, 4, 5, 6];
  }

  function buildCardHtml(st) {
    var acct = getActiveAccount();
    var isGuest = !acct || /^(tamu|guest)$/i.test(acct);
    var state = st || evaluateVip(isGuest, 0, acct);
    var tier = activeTier || state.tier;
    var lvls = tierLevels(tier);
    var pickLvl = inspectedLevel || (state.isGuest ? 1 : Math.min(18, Math.max(1, state.level)));
    if (lvls.indexOf(pickLvl) === -1) pickLvl = lvls[0];
    var reqForPick = VIP_THRESHOLDS[pickLvl - 1] || 0;
    var needMore = Math.max(0, reqForPick - state.totalTopup);
    var badgeLabel = state.isGuest ? "VIP 0" : ("VIP " + state.level);
    var displayAcct = state.isGuest ? "Tamu" : state.account;
    var barLeft = state.isGuest ? "0,00K" : fmtK(state.totalTopup);
    var barRight = state.isGuest ? "/ 10,00K" : ("/ " + fmtK(state.nextTarget));

    var tierButtonsHtml = ["Perunggu VIP", "Perak VIP", "Emas VIP"].map(function (t) {
      var on = tier === t;
      var bg = on ? "linear-gradient(90deg,#a855f7,#ec4899)" : "rgba(24,16,52,0.88)";
      var bc = on ? "rgba(244,114,182,0.85)" : "rgba(255,255,255,0.12)";
      var ic = t === "Perunggu VIP" ? "💎" : (t === "Perak VIP" ? "🥈" : "👑");
      var style = "flex:1;padding:9px 6px;border-radius:10px;border:1px solid " + bc + ";background:" + bg + ";color:#fff;font-size:11px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;";
      return tag("button", "type=\"button\" class=\"elvora-vip-tbtn\" data-vtier=\"" + t + "\" style=\"" + style + "\"", tag("span", "", ic) + tag("span", "", t));
    }).join("");

    var levelStripHtml = lvls.map(function (lv) {
      var sel = pickLvl === lv;
      var unlocked = !state.isGuest && state.level >= lv;
      var bcol = sel ? "#facc15" : (unlocked ? "rgba(74,222,128,0.45)" : "transparent");
      var fcol = sel ? "#fde047" : "#e2e8f0";
      var style = "flex:1;padding:7px 2px;border:none;border-bottom:2px solid " + bcol + ";background:transparent;color:" + fcol + ";font-size:11px;font-weight:800;cursor:pointer;";
      return tag("button", "type=\"button\" class=\"elvora-vip-lbtn\" data-vlvl=\"" + lv + "\" style=\"" + style + "\"", "VIP " + lv);
    }).join("");

    var creative20Note = state.isGuest
      ? "Mode Tamu (VIP 0) • Masuk akun & top up untuk membuka VIP 1–18."
      : (needMore === 0
          ? ("✨ VIP " + pickLvl + " sudah terbuka untuk " + displayAcct + " (akumulasi " + fmtRp(state.totalTopup) + ").")
          : ("✨ Butuh " + fmtRp(needMore) + " lagi untuk mencapai VIP " + pickLvl + " (syarat " + fmtRp(reqForPick) + ", akumulasi " + fmtRp(state.totalTopup) + ")."));

    var avatar = tag("div", "style=\"width:44px;height:44px;border-radius:999px;background:linear-gradient(135deg,#ec4899,#facc15);display:flex;align-items:center;justify-content:center;font-size:20px;color:#0f172a;font-weight:900;\"", "👑");
    var nameBlock = tag("div", "style=\"flex:1;\"", tag("div", "style=\"font-size:13px;font-weight:700;color:#e2e8f0;\"", displayAcct) + tag("div", "style=\"font-size:16px;font-weight:900;color:#ffffff;letter-spacing:0.3px;\"", badgeLabel));
    var tierBadge = tag("span", "style=\"padding:4px 8px;border-radius:999px;background:rgba(250,204,21,0.14);border:1px solid rgba(250,204,21,0.35);color:#fde047;font-size:10px;font-weight:800;\"", tier);
    var headerRow = tag("div", "style=\"display:flex;align-items:center;gap:10px;margin-bottom:10px;\"", avatar + nameBlock + tierBadge);

    var barNums = tag("span", "", tag("span", "style=\"color:#4ade80;font-weight:800;\"", barLeft) + " " + tag("strong", "style=\"color:#fff;\"", barRight));
    var barTop = tag("div", "style=\"display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:5px;\"", tag("span", "style=\"color:#cbd5e1;font-weight:600;\"", "Persyaratan Deposit") + barNums);
    var barFill = tag("div", "style=\"height:100%;width:" + state.pct + "%;background:linear-gradient(90deg,#a855f7,#ec4899,#facc15);\"", "");
    var barTrack = tag("div", "style=\"height:6px;border-radius:999px;background:rgba(148,163,184,0.22);overflow:hidden;\"", barFill);
    var nextLabel = state.isGuest ? "VIP 1" : ("VIP " + Math.min(18, state.level + 1));
    var barBot = tag("div", "style=\"display:flex;justify-content:flex-end;font-size:11px;color:#cbd5e1;margin-top:3px;\"", nextLabel);
    var reqBox = tag("div", "style=\"margin-bottom:8px;\"", barTop + barTrack + barBot);

    var introText = tag("div", "style=\"font-size:11.5px;color:#facc15;line-height:1.45;margin-bottom:12px;\"", "Semakin tinggi level VIP Anda, semakin banyak keuntungan dan hak eksklusif yang bisa Anda nikmati.");
    var secTitle = tag("div", "style=\"text-align:center;font-size:14px;font-weight:800;color:#ffffff;margin-bottom:8px;\"", "Sistem VIP Eksklusif");
    var tRow = tag("div", "style=\"display:flex;gap:6px;margin-bottom:8px;\"", tierButtonsHtml);
    var lRow = tag("div", "style=\"display:flex;border-bottom:1px solid rgba(255,255,255,0.12);margin-bottom:10px;\"", levelStripHtml);
    var subHead = tag("div", "style=\"text-align:center;font-size:13px;font-weight:800;color:#facc15;margin-bottom:8px;\"", "Setor sejumlah uang untuk menjadi VIP");
    var perks = tag("div", "style=\"padding:10px 12px;border-radius:12px;background:rgba(36,20,76,0.72);border:1px solid rgba(168,85,247,0.25);font-size:12px;line-height:1.65;color:#f1f5f9;margin-bottom:8px;\"",
      tag("div", "", "♠ Penarikan kemenangan.") + tag("div", "", "♥ Menerima reward VIP eksklusif setiap hari.") + tag("div", "", "♣ Mendapatkan diskon VIP eksklusif."));
    var noteBox = tag("div", "style=\"padding:7px 10px;border-radius:10px;background:rgba(250,204,21,0.09);border:1px dashed rgba(250,204,21,0.35);font-size:11px;color:#fde68a;margin-bottom:12px;\"", creative20Note);

    var depBtn = tag("button", "type=\"button\" id=\"elvoraVipGoDepositBtn\" style=\"width:100%;padding:11px 14px;border-radius:12px;border:none;background:linear-gradient(90deg,#38bdf8,#a855f7,#ec4899);color:#ffffff;font-size:14px;font-weight:900;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;\"", tag("span", "", "💳") + tag("span", "", "Deposit"));
    var pctTag = tag("div", "style=\"display:inline-flex;align-items:center;gap:4px;margin-top:5px;padding:2px 8px;border-radius:6px;background:rgba(245,158,11,0.22);border:1px solid rgba(250,204,21,0.45);color:#facc15;font-size:11px;font-weight:800;\"", "🎁 270%");
    var ctaBox = tag("div", "style=\"text-align:center;margin-bottom:14px;\"", depBtn + pctTag);

    var fairBox = tag("div", "style=\"padding:10px 12px;border-radius:12px;background:rgba(22,12,48,0.75);font-size:11px;line-height:1.5;color:#94a3b8;\"",
      tag("div", "style=\"font-weight:700;color:#cbd5e1;margin-bottom:3px;\"", "Peluang yang adil") + tag("div", "", "Permainan kami bersifat acak dan adil untuk semua pemain. Progres level VIP dihitung per akun aktif dan tidak bercampur antar user."));

    return tag("div", "class=\"elvora-ex-card\" id=\"elvoraVip8020Root\" style=\"text-align:left;padding:12px;border-radius:16px;background:linear-gradient(180deg,rgba(26,15,56,0.96),rgba(13,8,30,0.98));border:1px solid rgba(168,85,247,0.35);color:#f8fafc;\"",
      headerRow + reqBox + introText + secTitle + tRow + lRow + subHead + perks + noteBox + ctaBox + fairBox);
  }

  function matchesAccount(record, aliases) {
    if (!record || !aliases.length) return false;
    var candidates = [
      record.username, record.nickname, record.user, record.account, record.owner, record.userId
    ].map(norm).filter(Boolean);
    for (var i = 0; i < candidates.length; i++) {
      if (aliases.indexOf(candidates[i]) !== -1) return true;
    }
    return false;
  }

  async function refreshAccountVip() {
    var acct = getActiveAccount();
    if (!acct || /^(tamu|guest)$/i.test(acct)) {
      lastAccount = "";
      cachedState = evaluateVip(true, 0, "Tamu");
      return cachedState;
    }
    if (norm(acct) !== norm(lastAccount)) {
      lastAccount = acct;
      activeTier = null;
      inspectedLevel = null;
      cachedState = evaluateVip(false, 0, acct);
    }
    var low = norm(acct);
    try {
      var db = {};
      try {
        var res = await fetch("/api/elvora-db?_t=" + Date.now(), { cache: "no-store" });
        if (res.ok) {
          var raw = await res.json();
          db = (raw && raw.db && typeof raw.db === "object") ? raw.db : (raw || {});
        }
      } catch (_) {}
      var users = Array.isArray(db && db.users) ? db.users : [];
      var found = users.find(function (u) {
        if (!u) return false;
        return norm(u.username) === low || norm(u.nickname) === low || norm(u.id) === low;
      });
      var aliases = [low];
      if (found) {
        [found.username, found.nickname, found.id].forEach(function (x) {
          var nx = norm(x);
          if (nx && aliases.indexOf(nx) === -1) aliases.push(nx);
        });
      }
      var deps = Array.isArray(db && db.deposits) ? db.deposits : [];
      if (!deps.length) {
        try {
          var rDep = await fetch("/api/elvora-deposit?username=" + encodeURIComponent(acct) + "&_t=" + Date.now(), { cache: "no-store" });
          if (rDep.ok) {
            var dJson = await rDep.json();
            if (Array.isArray(dJson && dJson.deposits)) deps = dJson.deposits;
          }
        } catch (_) {}
      }
      var seenIds = {};
      var approvedSum = deps.reduce(function (sum, d) {
        if (!d) return sum;
        var st = String(d.status || "").trim().toUpperCase();
        if (st !== "APPROVED") return sum;
        if (!matchesAccount(d, aliases)) return sum;
        var did = String(d.id || d.code || "").trim();
        if (did) {
          if (seenIds[did]) return sum;
          seenIds[did] = true;
        }
        var amt = Math.max(0, Math.floor(Number(d.amount || d.nominal || d.rp || 0)));
        return sum + amt;
      }, 0);
      var adj = found ? Math.max(0, Math.floor(Number(found.vipAdjustment) || 0)) : 0;
      var total = approvedSum + adj;
      var labelName = (found && (found.nickname || found.username)) || acct;
      cachedState = evaluateVip(false, total, labelName);
      return cachedState;
    } catch (_) {
      return cachedState || evaluateVip(false, 0, acct);
    }
  }

  function paintVipContainer() {
    var root = document.getElementById("elvoraVip8020Root");
    if (!root) return;
    var nextHtml = buildCardHtml(cachedState);
    var temp = document.createElement("div");
    temp.innerHTML = nextHtml;
    var fresh = temp.firstElementChild;
    if (fresh && root.outerHTML !== fresh.outerHTML) {
      root.outerHTML = fresh.outerHTML;
    }
  }

  window.elvoraRenderVipBodyHtml = function () {
    setTimeout(function () {
      refreshAccountVip().then(paintVipContainer);
    }, 15);
    return buildCardHtml(cachedState);
  };

  window.elvoraSyncVipNow = function () {
    return refreshAccountVip().then(paintVipContainer);
  };

  document.addEventListener("click", function (ev) {
    var t = ev.target && ev.target.closest ? ev.target : null;
    if (!t) return;
    var tb = t.closest("[data-vtier]");
    if (tb) {
      activeTier = tb.getAttribute("data-vtier");
      inspectedLevel = null;
      paintVipContainer();
      return;
    }
    var lb = t.closest("[data-vlvl]");
    if (lb) {
      inspectedLevel = Number(lb.getAttribute("data-vlvl")) || 1;
      paintVipContainer();
      return;
    }
    if (t.closest("#elvoraVipGoDepositBtn")) {
      var dTab = document.querySelector(".elvora-ex-subtab[data-dtab='deposit']");
      if (dTab) dTab.click();
      return;
    }
    if (t.closest("#elvora-auth-submit")) {
      activeTier = null;
      inspectedLevel = null;
      cachedState = null;
      setTimeout(function () { refreshAccountVip().then(paintVipContainer); }, 250);
    }
  }, true);

  refreshAccountVip().then(paintVipContainer);
  setInterval(function () { refreshAccountVip().then(paintVipContainer); }, 3000);
})();
