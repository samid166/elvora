/* ELVORA_CORE_SYNC_EXTERNAL_V2_SPLIT_MODE */
(function () {
  if (window.__elvoraCoreSyncExternalV2) return;
  window.__elvoraCoreSyncExternalV2 = true;

  var MODE_KEY = "elvora_refresh_mode_v2"; // "ai" | "slot"
  var USER_KEYS = ["elvora_username", "elvora_user_nickname", "elvora_active_user"];
  var BAL_KEYS = ["elvora_slot_rp_balance_v2", "elvora_user_rp_balance_v1"];
  var BAL_IDS = ["elvora-mw-pts", "elvoraProfSaldoVal", "elvoraProfAvailLbl", "elvoraWdBalText"];

  function fmtRp(n) {
    return "Rp" + Math.max(0, Math.floor(Number(n || 0))).toLocaleString("id-ID");
  }

  function writeBalanceEverywhere(val) {
    var num = Math.max(0, Math.floor(Number(val || 0)));
    BAL_KEYS.forEach(function (k) {
      try { localStorage.setItem(k, String(num)); } catch (_) {}
    });
    var text = fmtRp(num);
    BAL_IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.textContent !== text) el.textContent = text;
    });
  }

  function clearUserSession() {
    USER_KEYS.forEach(function (k) {
      try { localStorage.removeItem(k); } catch (_) {}
    });
    try { if (window.currentUser) window.currentUser = null; } catch (_) {}
    writeBalanceEverywhere(0);
  }

  function detectCurrentUser() {
    var u = "";
    try {
      if (window.currentUser) {
        u = String(window.currentUser.username || window.currentUser.nickname || window.currentUser.name || "").trim();
      }
    } catch (_) {}
    if (!u) {
      for (var i = 0; i < USER_KEYS.length; i++) {
        try {
          var v = String(localStorage.getItem(USER_KEYS[i]) || "").trim();
          if (v) { u = v; break; }
        } catch (_) {}
      }
    }
    if (!u) {
      var chip = document.querySelector(".elvora-mw-av-chip");
      if (chip) {
        var raw = (chip.textContent || "").replace(/^[^\w@]+/, "").trim();
        if (raw && !/^tamu$/i.test(raw)) u = raw;
      }
    }
    return u;
  }

  async function syncUserBalance(overrideName) {
    var ident = String(overrideName || detectCurrentUser() || "").trim();
    if (!ident || /^tamu$/i.test(ident)) {
      writeBalanceEverywhere(0);
      return;
    }
    var low = ident.toLowerCase();
    try {
      var resp = await fetch("/api/elvora-db?_t=" + Date.now(), { cache: "no-store" });
      if (!resp.ok) return;
      var payload = await resp.json();
      var db = (payload && payload.db) ? payload.db : payload;
      var users = Array.isArray(db && db.users) ? db.users : [];
      var match = users.find(function (item) {
        if (!item) return false;
        var a = String(item.username || "").trim().toLowerCase();
        var b = String(item.nickname || "").trim().toLowerCase();
        var c = String(item.id || "").trim().toLowerCase();
        return (a && a === low) || (b && b === low) || (c && c === low);
      });
      if (match) {
        writeBalanceEverywhere(Number(match.balance || 0));
      }
    } catch (_) {}
  }

  function isSlotLobbyVisible() {
    var lobby = document.getElementById("elvora-mw-lobby");
    if (!lobby) return false;
    var disp = lobby.style.display || getComputedStyle(lobby).display;
    return lobby.classList.contains("is-unlocked") || (disp && disp !== "none");
  }

  function getSavedMode() {
    try {
      var m = localStorage.getItem(MODE_KEY);
      return m === "slot" ? "slot" : "ai";
    } catch (_) {
      return "ai";
    }
  }

  function setSavedMode(mode) {
    try { localStorage.setItem(MODE_KEY, mode === "slot" ? "slot" : "ai"); } catch (_) {}
  }

  // MEKANISME 2 (SLOT): Buka kembali lobi slot saat mode tersimpan adalah "slot"
  function applySlotRefreshMechanism() {
    var lobby = document.getElementById("elvora-mw-lobby");
    if (!lobby) return;
    lobby.classList.add("is-unlocked");
    lobby.style.setProperty("display", "block", "important");
    lobby.style.setProperty("visibility", "visible", "important");
  }

  // MEKANISME 1 (AI): Pastikan tampilan AI tidak disembunyikan paksa saat mode "ai"
  function applyAiRefreshMechanism() {
    if (document.body) document.body.classList.remove("elvora-restoring-lobby");
  }

  var initialMode = getSavedMode();
  if (initialMode === "slot") {
    var styleEl = document.createElement("style");
    styleEl.id = "elvora-slot-refresh-style";
    styleEl.textContent = "body.elvora-restoring-lobby > *:not(#elvora-mw-lobby):not(script):not(style) { opacity: 0 !important; }";
    (document.head || document.documentElement).appendChild(styleEl);
    if (document.body) document.body.classList.add("elvora-restoring-lobby");
  } else {
    applyAiRefreshMechanism();
  }

  document.addEventListener("click", function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest("button, a, [role='button']") : null;
    if (!btn) return;
    var txt = (btn.textContent || "").toLowerCase().trim();
    var attr = ((btn.id || "") + " " + (btn.className || "")).toLowerCase();

    if (/logout|sign\s*out/.test(txt) || /logout|signout/.test(attr)) {
      clearUserSession();
      return;
    }

    if (btn.id === "elvora-auth-submit") {
      var inp = document.getElementById("elvora-auth-username") || document.querySelector("input[name='username'], input[placeholder*='Username']");
      var val = inp ? String(inp.value || "").trim() : "";
      if (val) {
        try { localStorage.setItem("elvora_username", val); } catch (_) {}
      }
      [180, 550, 1100].forEach(function (ms) {
        setTimeout(function () { syncUserBalance(val); }, ms);
      });
    }

    // Tombol keluar dari portal/slot menuju Elvora AI -> set mode ke "ai"
    if (
      txt === "keluar" ||
      (btn.closest && btn.closest("#elvora-btn-exit-elvora-ai, #elvora-mw-exit, [data-exit-ai], [onclick*=exitToAi]"))
    ) {
      setSavedMode("ai");
      applyAiRefreshMechanism();
      return;
    }

    // Setelah klik lain, cek apakah lobi slot terbuka -> set mode ke "slot"
    setTimeout(function () {
      if (isSlotLobbyVisible()) {
        setSavedMode("slot");
      }
    }, 160);
  }, true);

  function onPageLoadSync() {
    var mode = getSavedMode();
    if (mode === "slot") {
      applySlotRefreshMechanism();
      setTimeout(function () {
        if (document.body) document.body.classList.remove("elvora-restoring-lobby");
      }, 150);
    } else {
      applyAiRefreshMechanism();
    }
    syncUserBalance();
  }

  setInterval(function () {
    syncUserBalance();
    if (isSlotLobbyVisible() && getSavedMode() !== "slot") {
      setSavedMode("slot");
    }
  }, 2000);

  window.addEventListener("DOMContentLoaded", function () {
    onPageLoadSync();
    setTimeout(onPageLoadSync, 400);
  });
  setTimeout(onPageLoadSync, 200);
})();
