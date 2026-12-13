/* ── persistence: schema v2 + real migration + per-lift history ─────────────
   Browser global (window.Gym) + Node module. localStorage is referenced at
   call time and guarded, so requiring this file in Node never throws. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    /* flat-namespace registration with a collision guard: two modules that
       export the same key must never silently clobber each other.            */
    root.Gym = root.Gym || {};
    var mod = factory(), k;
    for (k in mod) if (Object.prototype.hasOwnProperty.call(mod, k)) {
      if (Object.prototype.hasOwnProperty.call(root.Gym, k) && typeof console === "object") console.warn("[gym] duplicate export: " + k);
      root.Gym[k] = mod[k];
    }
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CURRENT = 5;
  var STORE = "gym-tool-v2";   // legacy key name; payload `v` is authoritative
  var LEGACY = "gym-tool-v1";  // v1 payload read once, then migrated
  var QUARANTINE = STORE + "-corrupt";
  var SNAPSHOT = STORE + "-snapshot";
  var THEME_KEY = "gym-theme";
  var HISTORY_MAX = 520;       // ~10 years of weekly sessions per lift
  var SESSION_MAX = 520;       // completed-session log cap (same horizon)
  var SETS_MAX = 12;           // sets kept per lift record / history entry
  var DONE_MAX = 12;           // the program schedules at most 3 sets per lift,
                               // so a huge imported count is hostile, not data
  var ACC_SEC_MAX = 8 * 3600;  // 8 h ceiling for one workout clock
  var BODYWEIGHT_MAX = 700;    // lb
  var SET_LOAD_MAX = 2000;     // same bounds the UI clamps to (B3-18)
  var SWAP_ALT_MAX = 120;      // the longest approved alt name is ~90 chars (B6-06)
  var SET_REPS_MAX = 999;
  var RIR_MAX = 4;

  var loadError = null;

  /** Random-ish id: crypto.randomUUID when present, Date+random otherwise. */
  function uid(prefix) {
    try {
      if (typeof crypto !== "undefined" && crypto.randomUUID) return prefix + "_" + crypto.randomUUID();
    } catch (e) {}
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  /** Read a raw string from localStorage; null when it is absent or throws. */
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  /** Write a string to localStorage; false when the write is refused. */
  function write(key, val) { try { localStorage.setItem(key, val); return true; } catch (e) { return false; } }

  /* open on today's training day; off days land on Fri, the next session.
     Split "4" (Nov 26, 2026) adds Monday; Tue–Thu land on Fri. */
  function todayDay(split) {
    var d = new Date().getDay();
    if (split === "4" && d === 1) return "mon";
    return d === 6 ? "sat" : (d === 0 ? "sun" : "fri");
  }
  /* the actual weekday when it is a training day, else null */
  function actualDay(split) {
    var d = new Date().getDay();
    if (split === "4" && d === 1) return "mon";
    return d === 5 ? "fri" : d === 6 ? "sat" : d === 0 ? "sun" : null;
  }
  /** True only for real training-day keys (mon exists only in the 4-day split,
      but a session banked under it must stay valid after toggling back). */
  function validDay(d) { return d === "fri" || d === "sat" || d === "sun" || d === "mon"; }
  /** True only for a real-calendar "YYYY-MM-DD": components must round-trip
      through Date, so 2025-02-29 / 2026-04-31 are rejected, not rolled. */
  function validDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    var dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  /** A fresh, unclocked session for `day` on `date` (defaults to today). */
  function emptySession(day, date) {
    return {
      id: uid("ses"), date: validDate(date) ? date : dateKey(),
      day: validDay(day) ? day : todayDay(),
      startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active"
    };
  }
  /** A payload with no data: current version, today's day, empty state. */
  function emptyPayload() {
    return {
      v: CURRENT, cur: todayDay(), idx: 0, state: {}, liftHistory: {},
      lastBackup: null, active: emptySession(todayDay()), sessionLog: [],
      bodyweight: 165, bodyweightSet: false, deloadSince: null, split: "3"
    };
  }

  /* sanitize untrusted backups at the data boundary, before innerHTML render */
  function num(v, dflt) {
    var n = typeof v === "number" ? v : Number(v);
    return isFinite(n) ? n : dflt;
  }
  /* counts clamped before iteration: `done: 1e9` would backfill a billion rows */
  function clampCount(v, max) {
    var n = num(v, 0);
    return n < 0 ? 0 : (n > max ? max : n);
  }
  /* two decimals, like the load stepper/typed paths (program.js round2) */
  function round2(v) { return Math.round(v * 100) / 100; }
  /** True for the prototype-poisoning key names. */
  function unsafeKey(k) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") return true;
    /* any other Object.prototype member surfaces as a bogus Object.keys entry — screened (v176) */
    return k in Object.prototype;
  }
  /* only a real object is data the app can read; the rest drops at the boundary */
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  /* real progress carried, for merge ties: zero progress is a default — unless it carries a swap   */
  function progressScore(r) {
    if (!isObj(r)) return -1;
    return (r.done || 0) * 1000 + (Array.isArray(r.sets) ? r.sets.length : 0) * 10 + (r.topHits || 0);
  }
  function swapIntent(r) {
    return isObj(r) && ((typeof r.swapAlt === "string" && !!r.swapAlt) || (isObj(r.swapLoads) && Object.keys(r.swapLoads).length > 0));
  }
  /** Delete `__proto__` / `constructor` / `prototype` keys from an object. */
  function stripUnsafeKeys(obj) {
    if (!obj || typeof obj !== "object") return obj;
    var keys = Object.keys(obj), i;
    for (i = 0; i < keys.length; i++) if (unsafeKey(keys[i])) delete obj[keys[i]];
    return obj;
  }
  /** True when `key` is a direct own property of `obj`, never inherited. */
  function own(obj, key) {
    return obj && Object.prototype.hasOwnProperty.call(obj, key);
  }
  /** Coerce an existing key to a finite number, falling back to `dflt`. */
  function coerceNum(obj, key) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, key)) obj[key] = num(obj[key], 0);
  }
  /** Normalize non-object set items, then coerce load/reps/rir in place. */
  function sanitizeSets(arr) {
    if (!Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var set = isObj(arr[i]) ? arr[i] : (arr[i] = {});
      if (set) {
        stripUnsafeKeys(set);
        coerceNum(set, "load"); coerceNum(set, "reps"); coerceNum(set, "rir");
        /* clamp (B5-15), then round like the writers: load 2dp, reps/rir int (v406) */
        set.load = round2(clampCount(set.load, SET_LOAD_MAX));
        set.reps = Math.round(clampCount(set.reps, SET_REPS_MAX));
        set.rir = Math.round(clampCount(set.rir, RIR_MAX));
        if (Object.prototype.hasOwnProperty.call(set, "kind")) set.kind = String(set.kind);
        /* N10: per-set timestamps + the edited mark survive import,
           normalized — a plausible epoch ms or nothing at all. */
        if (typeof set.t === "number" && isFinite(set.t) && set.t > 946684800000 && set.t < 4102444800000) set.t = Math.round(set.t);
        else if (Object.prototype.hasOwnProperty.call(set, "t")) delete set.t;
        if (set.edited !== true && Object.prototype.hasOwnProperty.call(set, "edited")) delete set.edited;
      }
    }
  }
  /** Normalise the `sets` field: sanitize array items, cap at SETS_MAX,
      replace a non-array with an empty one.                                    */
  function sanitizeSetsField(obj) {
    if (!obj || typeof obj !== "object") return;
    if (Object.prototype.hasOwnProperty.call(obj, "sets")) {
      if (Array.isArray(obj.sets)) {
        if (obj.sets.length > SETS_MAX) obj.sets = obj.sets.slice(0, SETS_MAX);
        sanitizeSets(obj.sets);
      } else obj.sets = [];
    }
  }
  /** Coerce a state record's numbers, cap done/topHits at DONE_MAX. */
  function sanitizeRecord(r) {
    if (!isObj(r)) return r;
    stripUnsafeKeys(r);               // nested `__proto__` must not survive the boundary
    coerceNum(r, "load"); coerceNum(r, "reps"); coerceNum(r, "rir"); coerceNum(r, "swapLoad"); // B6-07: the alternate's working load coerces like load
    /* cap the record's own load (B5-15), then round like its sets (v406); existing keys only */
    if (own(r, "load")) r.load = round2(clampCount(r.load, SET_LOAD_MAX));
    if (own(r, "swapLoad")) r.swapLoad = round2(clampCount(r.swapLoad, SET_LOAD_MAX));
    if (own(r, "reps")) r.reps = Math.round(clampCount(r.reps, SET_REPS_MAX));
    if (own(r, "rir")) r.rir = Math.round(clampCount(r.rir, RIR_MAX));
    if (own(r, "done")) r.done = Math.round(clampCount(r.done, DONE_MAX)); // v410: counts round like reps (writers store integers)
    if (own(r, "topHits")) r.topHits = Math.round(clampCount(r.topHits, DONE_MAX));
    if (r.lastRir !== null && Object.prototype.hasOwnProperty.call(r, "lastRir")) { coerceNum(r, "lastRir"); r.lastRir = Math.round(r.lastRir); } // v406: a copied rir, rounds like rir
    /* B6-06: swap marker — sane short string or null; absent stays absent */
    if (Object.prototype.hasOwnProperty.call(r, "swapAlt")) {
      r.swapAlt = typeof r.swapAlt === "string" && r.swapAlt.length <= SWAP_ALT_MAX ? r.swapAlt : null;
    }
    /* N14: per-alternate loads keep only sane entries; a non-object becomes {} */
    if (Object.prototype.hasOwnProperty.call(r, "swapLoads")) {
      if (isObj(r.swapLoads) && !Array.isArray(r.swapLoads)) {
        var cleanLoads = {};
        Object.keys(r.swapLoads).forEach(function (k) {
          var v = Number(r.swapLoads[k]);
          if (k.length > 0 && k.length <= SWAP_ALT_MAX && isFinite(v) && v >= 0 && !unsafeKey(k))
            cleanLoads[k] = round2(v > SET_LOAD_MAX ? SET_LOAD_MAX : v); // B5-15 ceiling + v406 2dp like load
        });
        r.swapLoads = cleanLoads;
      } else r.swapLoads = {};
    }
    if (Object.prototype.hasOwnProperty.call(r, "exId")) r.exId = typeof r.exId === "string" ? r.exId : String(r.exId);
    if (Object.prototype.hasOwnProperty.call(r, "bw")) r.bw = !!r.bw;
    sanitizeSetsField(r);
    return r;
  }
  /** Coerce a history entry's numbers, cap setsDone at SETS_MAX. */
  function sanitizeEntry(e) {
    if (!isObj(e)) return e;
    stripUnsafeKeys(e);
    /* a non-date poisons the date maps: the entry drops; dateless legacy stays */
    if (own(e, "date") && !validDate(e.date)) return null;
    coerceNum(e, "load"); coerceNum(e, "reps"); coerceNum(e, "rir");
    /* representative load feeds suggestion/PR (B5-15); rounded like its sets (v406) */
    if (own(e, "load")) e.load = round2(clampCount(e.load, SET_LOAD_MAX));
    if (own(e, "reps")) e.reps = Math.round(clampCount(e.reps, SET_REPS_MAX)); // entrySets synthesizes a sets-less entry's flat reps/rir into sets
    if (own(e, "rir")) e.rir = Math.round(clampCount(e.rir, RIR_MAX));
    if (own(e, "setsDone")) e.setsDone = Math.round(clampCount(e.setsDone, SETS_MAX)); // v410: Prev reads this raw when sets are absent
    if (Object.prototype.hasOwnProperty.call(e, "hitTop")) e.hitTop = !!e.hitTop;
    if (Object.prototype.hasOwnProperty.call(e, "deload")) e.deload = e.deload === true; // literal true only — a foreign "false" string is truthy
    if (Object.prototype.hasOwnProperty.call(e, "partial")) e.partial = e.partial === true; // v386: same rule — only literal true marks a partial session
    if (Object.prototype.hasOwnProperty.call(e, "bw")) e.bw = !!e.bw;
    if (Object.prototype.hasOwnProperty.call(e, "assist")) e.assist = !!e.assist; // N15: banked assistance marker
    if (own(e, "bwKg")) {
      e.bwKg = num(e.bwKg, 0);
      if (!(e.bwKg > 0 && e.bwKg <= BODYWEIGHT_MAX)) delete e.bwKg;
      else e.bwKg = round2(e.bwKg); // v406: banked bodyweight, rounds like a load
    }
    if (Object.prototype.hasOwnProperty.call(e, "exId")) e.exId = typeof e.exId === "string" ? e.exId : String(e.exId);
    /* B6-06: entry swap marker, same bounds */
    if (Object.prototype.hasOwnProperty.call(e, "swap")) {
      e.swap = typeof e.swap === "string" && e.swap.length <= SWAP_ALT_MAX ? e.swap : null;
    }
    /* v365: owning-session stamp — trimmed strings ≤64 survive; junk drops */
    if (own(e, "sid")) {
      e.sid = typeof e.sid === "string" ? e.sid.trim() : "";
      if (!e.sid || e.sid.length > 64) delete e.sid;
    }
    sanitizeSetsField(e);
    return e;
  }
  /** Coerce a session, clamping accSec/durationSec to ACC_SEC_MAX. */
  function sanitizeSession(s) {
    if (!isObj(s)) return s;
    stripUnsafeKeys(s);
    /* id trim+cap (v366): " ses_a " would split one workout across two stamps */
    s.id = typeof s.id === "string" ? s.id.trim().slice(0, 64) : "";
    if (!s.id || unsafeKey(s.id)) s.id = uid("ses");
    s.date = validDate(s.date) ? s.date : dateKey();
    s.day = validDay(s.day) ? s.day : "fri";
    s.status = s.status === "complete" ? "complete" : "active";
    s.startedAt = typeof s.startedAt === "number" && isFinite(s.startedAt) ? s.startedAt : null;
    s.endedAt = typeof s.endedAt === "number" && isFinite(s.endedAt) ? s.endedAt : null;
    s.accSec = typeof s.accSec === "number" && isFinite(s.accSec) && s.accSec > 0 ? Math.min(s.accSec, ACC_SEC_MAX) : 0;
    /* a stamp predating startedAt is corrupt */
    s.runningSince = typeof s.runningSince === "number" && isFinite(s.runningSince) && s.runningSince > 0 && (s.startedAt == null || s.runningSince >= s.startedAt) ? s.runningSince : null;
    if (own(s, "durationSec")) s.durationSec = clampCount(s.durationSec, ACC_SEC_MAX);
    if (!isObj(s.lifts)) s.lifts = {};
    stripUnsafeKeys(s.lifts);
    for (var k in s.lifts) if (own(s.lifts, k)) {
      if (!isObj(s.lifts[k])) delete s.lifts[k];
      else sanitizeRecord(s.lifts[k]);
    }
    return s;
  }
  /** Sanitize records/history/sessions in place; drop non-object values. */
  function sanitizePayload(p) {
    var k, i;
    stripUnsafeKeys(p.state);
    stripUnsafeKeys(p.liftHistory);
    for (k in p.state) if (own(p.state, k)) {
      /* a null / non-object record drops (getLift injects defaults). */
      if (!isObj(p.state[k])) delete p.state[k];
      else sanitizeRecord(p.state[k]);
    }
    for (k in p.liftHistory) if (own(p.liftHistory, k)) {
      if (!Array.isArray(p.liftHistory[k])) p.liftHistory[k] = [];
      for (i = 0; i < p.liftHistory[k].length; i++) {
        if (!isObj(p.liftHistory[k][i])) p.liftHistory[k][i] = null;
        else p.liftHistory[k][i] = sanitizeEntry(p.liftHistory[k][i]);
      }
      p.liftHistory[k] = p.liftHistory[k].filter(function (e) { return e !== null; });
      if (p.liftHistory[k].length > HISTORY_MAX) p.liftHistory[k] = p.liftHistory[k].slice(-HISTORY_MAX); // cap like every writer
    }
    if (Array.isArray(p.sessionLog)) {
      for (i = 0; i < p.sessionLog.length; i++) {
        /* a dateless/invalid-dated log entry drops, never re-dates to today (B5-16) */
        if (!isObj(p.sessionLog[i]) || !validDate(p.sessionLog[i].date)) p.sessionLog[i] = null;
        else sanitizeSession(p.sessionLog[i]);
      }
      p.sessionLog = p.sessionLog.filter(function (s) { return s !== null; });
    }
    if (isObj(p.active)) sanitizeSession(p.active);
    return p;
  }

  /** Fill missing/invalid fields, cap the session log, then sanitize. */
  function normalize(p) {
    if (!isObj(p.state)) p.state = {};
    if (!isObj(p.liftHistory)) p.liftHistory = {};
    stripUnsafeKeys(p.state);
    stripUnsafeKeys(p.liftHistory);
    if (typeof p.idx !== "number" || !isFinite(p.idx) || Math.floor(p.idx) !== p.idx || p.idx < 0) p.idx = 0; // whole numbers only
    if (!validDay(p.cur)) p.cur = "fri";
    p.lastBackup = validDate(p.lastBackup) ? p.lastBackup : null;
    /* 1dp like saveBw (app.js): imported fractions don't display verbatim (v406) */
    p.bodyweight = typeof p.bodyweight === "number" && isFinite(p.bodyweight) && p.bodyweight > 0 && p.bodyweight <= BODYWEIGHT_MAX ? Math.round(p.bodyweight * 10) / 10 : 165;
    p.bodyweightSet = p.bodyweightSet === true;
    /* B6-09: deloadSince is additive on v5 — kept only as a real date. */
    p.deloadSince = validDate(p.deloadSince) ? p.deloadSince : null;
    /* the split toggle is additive on v5 — kept only as exactly "4". */
    p.split = p.split === "4" ? "4" : "3";
    if (!isObj(p.active)) p.active = emptySession(p.cur);
    sanitizeSession(p.active);
    if (!Array.isArray(p.sessionLog)) p.sessionLog = [];
    if (p.sessionLog.length > SESSION_MAX) p.sessionLog = p.sessionLog.slice(-SESSION_MAX);
    p.v = CURRENT;
    return sanitizePayload(p);
  }

  /* Latest history date + day key: attaches an upgraded v2 payload to its
     session (so a completed week can roll over). */
  function latestHistory(p) {
    var best = null, k, arr, i, e;
    for (k in p.liftHistory) if (Object.prototype.hasOwnProperty.call(p.liftHistory, k)) {
      arr = p.liftHistory[k];
      if (!Array.isArray(arr)) continue;
      for (i = 0; i < arr.length; i++) {
        e = arr[i];
        if (e && validDate(e.date) && (!best || e.date > best.date)) best = { date: e.date, day: k.split(":")[0] };
      }
    }
    return best;
  }

  /* v1/v2 → v3: the old key name is kept; old history entries become the
     per-lift index, sessions counted by distinct history dates. */
  function migrateV2(p) {
    var out = {
      v: 3,
      cur: p.cur || "fri", idx: typeof p.idx === "number" ? p.idx : 0,
      state: isObj(p.state) ? p.state : {},
      liftHistory: isObj(p.liftHistory) ? p.liftHistory : {},
      lastBackup: typeof p.lastBackup === "string" ? p.lastBackup : null,
      sessionLog: [], bodyweight: 75
    };
    var anyDone = false, k;
    for (k in out.state) if (Object.prototype.hasOwnProperty.call(out.state, k) && isObj(out.state[k]) && (out.state[k].done || 0) > 0) anyDone = true;
    var latest = latestHistory(out);
    var date = anyDone && latest ? latest.date : dateKey();
    var day = anyDone && latest && validDay(latest.day) ? latest.day : (out.cur || "fri");
    out.active = emptySession(day, date);
    return out;
  }

  /* v3 stored bodyweight/bwKg in kg; the programme's loads were lb. Convert once. */
  function migrateV3(p) {
    var K = 2.20462, k, arr, i;
    if (typeof p.bodyweight === "number" && isFinite(p.bodyweight) && p.bodyweight > 0) {
      p.bodyweight = Math.round(p.bodyweight * K * 10) / 10;
    }
    var lh = isObj(p.liftHistory) ? p.liftHistory : {};
    for (k in lh) if (own(lh, k) && Array.isArray(lh[k])) {
      arr = lh[k];
      for (i = 0; i < arr.length; i++) {
        if (arr[i] && typeof arr[i].bwKg === "number" && isFinite(arr[i].bwKg) && arr[i].bwKg > 0) {
          arr[i].bwKg = Math.round(arr[i].bwKg * K * 10) / 10;
        }
      }
    }
    p.v = 4;
    return p;
  }

  /* v411 (N1): foreign-shape sniffing on the RAW parse: every present
     payload key must be the right container AND the parse must carry
     ≥1 datum (dated/numeric entry or record field, dated session) or
     ≥1 signal (active object, finite savedAt, bodyweight>0). Shape
     signals only, never counts (a fresh empty export carries active +
     bodyweight). Key names + a bodyweight still slips through —
     provenance is unprovable; sanitize + the pre-restore snapshot bound it. */
  function finNum(o, k) { return own(o, k) && typeof o[k] === "number" && isFinite(o[k]); }
  function entryDatum(e) {
    return isObj(e) && (validDate(e.date) || finNum(e, "load") || finNum(e, "reps") || finNum(e, "setsDone"));
  }
  function looksLikeGym(p) {
    var present = false, k, i, arr, r, s;
    if (own(p, "state")) { if (!isObj(p.state)) return false; present = true; }
    if (own(p, "liftHistory")) { if (!isObj(p.liftHistory)) return false; present = true; }
    if (own(p, "sessionLog")) { if (!Array.isArray(p.sessionLog)) return false; present = true; }
    if (!present) return false;
    if (isObj(p.active) || finNum(p, "savedAt") ||
        (finNum(p, "bodyweight") && p.bodyweight > 0)) return true;
    if (isObj(p.state)) for (k in p.state) if (own(p.state, k)) {
      r = p.state[k];
      if (isObj(r) && (finNum(r, "done") || finNum(r, "load") || finNum(r, "reps") ||
          finNum(r, "rir") || finNum(r, "topHits") || finNum(r, "swapLoad") ||
          typeof r.swapAlt === "string")) return true;
    }
    if (isObj(p.liftHistory)) for (k in p.liftHistory) if (own(p.liftHistory, k) && Array.isArray(p.liftHistory[k])) {
      arr = p.liftHistory[k];
      for (i = 0; i < arr.length; i++) if (entryDatum(arr[i])) return true;
    }
    if (Array.isArray(p.sessionLog)) for (i = 0; i < p.sessionLog.length; i++) {
      s = p.sessionLog[i];
      if (isObj(s) && validDate(s.date)) return true;
    }
    return false;
  }

  /* v1 → v2 → v3 → v4 → v5; future flagged, never dropped. v4 bodyweightSet:
     165=unset default, else a real choice. The v400 own-key guard is now
     looksLikeGym (v411): still BEFORE migration synthesizes keys, still
     AFTER the future check (keyless v99 flags). */
  function migrate(raw) {
    var p;
    try { p = JSON.parse(raw); } catch (e) { return null; }
    if (!p || typeof p !== "object") return null;
    if (typeof p.v === "number" && p.v > CURRENT) return { __future: p };
    if (!looksLikeGym(p)) return null;
    if (p.v === CURRENT) return normalize(p);
    if (p.v === 1 || p.v === 2) p = migrateV3(migrateV2(p));
    else if (p.v === 3) p = migrateV3(p);
    else if (p.v !== 4) return null;
    p.bodyweightSet = p.bodyweight !== 165;
    p.v = CURRENT;
    return normalize(p);
  }

  /* ── corrupt-payload salvage (B4-02): recover as far as bytes balance;
     truncated tail never guessed; hostile keys die in sanitize.          */
  function skipWs(s, i) {
    while (i < s.length) {
      var c = s[i];
      if (c === " " || c === "\n" || c === "\r" || c === "\t") i++;
      else break;
    }
    return i;
  }
  /** Index just past the JSON string starting at `i`, or -1 when unbalanced. */
  function jsonStringEnd(s, i) {
    var esc = false;
    for (i = i + 1; i < s.length; i++) {
      var c = s[i];
      if (esc) { esc = false; continue; }
      if (c === "\\") esc = true;
      else if (c === '"') return i + 1;
    }
    return -1;
  }
  /** Index just past the balanced `{...}` / `[...]` value at `start`, or -1. */
  function balancedEnd(s, start) {
    var c0 = s[start], close = c0 === "{" ? "}" : (c0 === "[" ? "]" : null);
    if (!close) return -1;
    var depth = 0, inStr = false, esc = false, i, c;
    for (i = start; i < s.length; i++) {
      c = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) return i + 1;
        if (depth < 0) return -1;
      }
    }
    return -1;
  }
  /** Index of the `,` / closing bracket that ends the primitive at `i`. */
  function primitiveEnd(s, i) {
    while (i < s.length) {
      var c = s[i];
      if (c === "," || c === "}" || c === "]") return i;
      if (c === '"') {
        var e = jsonStringEnd(s, i);
        if (e < 0) return -1;
        i = e; continue;
      }
      i++;
    }
    return -1;
  }
  /** Balanced object elements at the top level of the array at `start`.
      A candidate cut short at a `,{` boundary is abandoned (one dropped piece)
      and scanning restarts, so one mangled entry cannot swallow the rest. */
  function arrayObjects(s, start) {
    var pieces = [], dropped = 0, i = start + 1, depth = 0, cand = -1, prev = "[";
    var inStr = false, esc = false, c;
    while (i < s.length) {
      c = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        i++; continue;
      }
      if (c === '"') { inStr = true; prev = '"'; i++; continue; }
      if (c === "{") {
        if (depth === 0) { cand = i; depth = 1; }
        else if (depth === 1 && prev === ",") { if (cand >= 0) dropped++; cand = i; depth = 1; }
        else depth++;
        prev = "{"; i++; continue;
      }
      if (c === "}") {
        if (depth === 1 && cand >= 0) { pieces.push(s.slice(cand, i + 1)); cand = -1; depth = 0; }
        else if (depth > 0) depth--;
        prev = "}"; i++; continue;
      }
      if (c === "[") { depth++; prev = "["; i++; continue; }
      if (c === "]") { if (depth === 0) break; depth--; prev = "]"; i++; continue; }
      if (c === ",") { prev = ","; i++; continue; }
      if (c !== " " && c !== "\n" && c !== "\r" && c !== "\t") prev = c;
      i++;
    }
    if (cand >= 0) dropped++;          // truncated tail: dropped, never guessed
    return { pieces: pieces, dropped: dropped };
  }
  /** Per-key object arrays from the liftHistory object at `start`. */
  function historyGroups(s, start) {
    var groups = [], dropped = 0, i = skipWs(s, start + 1), key, keyEnd, res, end;
    while (i < s.length) {
      if (s[i] === "}") break;
      if (s[i] === ",") { i = skipWs(s, i + 1); continue; }
      if (s[i] !== '"') { end = primitiveEnd(s, i); if (end < 0) break; i = skipWs(s, end); continue; }
      keyEnd = jsonStringEnd(s, i);
      if (keyEnd < 0) break;
      try { key = JSON.parse(s.slice(i, keyEnd)); } catch (e) { key = null; }
      i = skipWs(s, keyEnd);
      if (s[i] !== ":") break;
      i = skipWs(s, i + 1);
      if (s[i] === "[") {
        end = balancedEnd(s, i);
        res = arrayObjects(s, i);
        dropped += res.dropped;
        if (typeof key === "string" && !unsafeKey(key)) groups.push({ key: key, pieces: res.pieces });
        else dropped += res.pieces.length;
        if (end < 0) break;
        i = skipWs(s, end);
      } else if (s[i] === "{") {
        end = balancedEnd(s, i);
        if (end < 0) break;
        i = skipWs(s, end);
      } else {
        end = primitiveEnd(s, i);
        if (end < 0) break;
        i = skipWs(s, end);
      }
    }
    return { groups: groups, dropped: dropped };
  }
  /** Position of the value that follows `"key":` in `s`, or -1. */
  function valueStart(s, key) {
    var needle = '"' + key + '"', at = s.indexOf(needle), i;
    while (at >= 0) {
      i = skipWs(s, at + needle.length);
      if (s[i] === ":") return skipWs(s, i + 1);
      at = s.indexOf(needle, at + 1);
    }
    return -1;
  }
  function safeParse(s) {
    try { return JSON.parse(s); } catch (e) { return undefined; }
  }
  /** Case A: the bytes do not parse — recover balanced pieces from the text. */
  function salvageText(raw) {
    var out = { liftHistory: {}, sessionLog: [], recovered: 0, dropped: 0 };
    var at = valueStart(raw, "liftHistory"), res, g, j, obj, arr;
    if (at >= 0 && raw[at] === "{") {
      res = historyGroups(raw, at);
      out.dropped += res.dropped;
      for (g = 0; g < res.groups.length; g++) {
        arr = [];
        for (j = 0; j < res.groups[g].pieces.length; j++) {
          obj = safeParse(res.groups[g].pieces[j]);
          if (!isObj(obj)) { out.dropped++; continue; }
          obj = sanitizeEntry(obj);
          if (!obj || !entryDatum(obj)) { out.dropped++; continue; } // v411: junk counts as dropped, never recovered
          arr.push(obj); out.recovered++;
        }
        if (arr.length) out.liftHistory[res.groups[g].key] = arr;
      }
    }
    at = valueStart(raw, "sessionLog");
    if (at >= 0 && raw[at] === "[") {
      res = arrayObjects(raw, at);
      out.dropped += res.dropped;
      for (j = 0; j < res.pieces.length; j++) {
        obj = safeParse(res.pieces[j]);
        if (!isObj(obj) || !validDate(obj.date)) { out.dropped++; continue; }
        out.sessionLog.push(sanitizeSession(obj)); out.recovered++;
      }
    }
    return out;
  }
  /** Case B: the bytes parse but are not a usable payload — keep object fields. */
  function salvagePayload(p) {
    var out = { liftHistory: {}, sessionLog: [], recovered: 0, dropped: 0 }, k, i, arr, e;
    if (isObj(p) && isObj(p.liftHistory)) {
      stripUnsafeKeys(p.liftHistory);
      for (k in p.liftHistory) if (own(p.liftHistory, k)) {
        if (!Array.isArray(p.liftHistory[k])) continue;
        arr = p.liftHistory[k];
        for (i = 0; i < arr.length; i++) {
          e = arr[i];
          if (!isObj(e)) { out.dropped++; continue; }
          e = sanitizeEntry(e);
          if (!e || !entryDatum(e)) { out.dropped++; continue; } // v411: junk counts as dropped, never recovered
          if (!own(out.liftHistory, k)) out.liftHistory[k] = [];
          out.liftHistory[k].push(e); out.recovered++;
        }
      }
    }
    if (isObj(p) && Array.isArray(p.sessionLog)) {
      for (i = 0; i < p.sessionLog.length; i++) {
        e = p.sessionLog[i];
        if (!isObj(e) || !validDate(e.date)) { out.dropped++; continue; }
        out.sessionLog.push(sanitizeSession(e)); out.recovered++;
      }
    }
    return out;
  }
  /** Recover history/session entries from a corrupt payload. Pure: reads
      neither localStorage nor the module state.                              */
  function salvage(raw) {
    if (typeof raw !== "string" || !raw) return { liftHistory: {}, sessionLog: [], recovered: 0, dropped: 0 };
    var p, ok = true;
    try { p = JSON.parse(raw); } catch (e) { ok = false; }
    return ok ? salvagePayload(p) : salvageText(raw);
  }

  /** Load from localStorage, migrating v1/v2; unparseable bytes are
      quarantined and an empty payload is returned.                            */
  function load() {
    loadError = null;
    var raw = read(STORE) || read(LEGACY);
    if (!raw) return emptyPayload();
    var m = migrate(raw);
    if (!m) {
      /* never overwrite bytes we failed to parse: keep a copy for recovery */
      quarantineMem = write(QUARANTINE, raw) ? null : raw;
      var s = salvage(raw);
      if (s.recovered > 0) {
        var saved = emptyPayload();
        saved.liftHistory = s.liftHistory;
        saved.sessionLog = s.sessionLog;
        saved = normalize(saved);
        loadError = { kind: "salvaged", recovered: s.recovered, dropped: s.dropped, key: QUARANTINE };
        return saved;
      }
      loadError = { kind: "corrupt", key: QUARANTINE };
      return emptyPayload();
    }
    if (m.__future) {
      futureMem = write(STORE + "-future", raw) ? null : raw;
      loadError = { kind: "future" };
      return emptyPayload();
    }
    return m;
  }
  /** The last load() failure ({kind:"corrupt"|"future"}), or null. */
  function lastLoadError() { return loadError; }

  /** Stamp the version and persist the payload as JSON. */
  function save(p) {
    if (!p) return false;
    p.v = CURRENT;
    p.savedAt = Date.now();
    return write(STORE, JSON.stringify(p));
  }
  /** v389: the persisted write stamp of a raw payload string, or null when
      absent/junk — a pure read for the app's two-tab freshness guard. */
  function savedAtOf(raw) {
    if (typeof raw !== "string" || !raw) return null;
    try {
      var p = JSON.parse(raw);
      return p && typeof p.savedAt === "number" && isFinite(p.savedAt) ? p.savedAt : null;
    } catch (e) { return null; }
  }
  /** The currently stored payload's write stamp (fresh read), or null. */
  function storedSavedAt() { return savedAtOf(read(STORE)); }

  /** Snapshot the current payload before a destructive action. */
  function snapshot(p, label) {
    return write(SNAPSHOT, JSON.stringify({ at: Date.now(), label: label || "pre-destructive", payload: p }));
  }
  /** Parse the snapshot written by snapshot(); null when absent or corrupt.
      Metadata is validated here: a junk `at` would throw in the boot
      footer's toISOString() and blank the app, so it is zeroed instead.    */
  function readSnapshot() {
    var s;
    try { s = JSON.parse(read(SNAPSHOT)); } catch (e) { return null; }
    if (!isObj(s) || !isObj(s.payload)) return null;
    if (typeof s.at !== "number" || !isFinite(s.at) || isNaN(new Date(s.at).getTime())) s.at = 0;
    return s;
  }
  /* v376: a failed quarantine/future write (quota) keeps the bytes here. */
  var quarantineMem = null, futureMem = null;
  /** The raw bytes quarantined by the last failed load, or null. */
  function quarantineRaw() { return read(QUARANTINE) || quarantineMem; }
  /** The raw bytes of the newer-version payload preserved by load(), or null. */
  function futureRaw() { return read(STORE + "-future") || futureMem; }

  /** Serialize a payload for export. */
  function exportPayload(p) { return JSON.stringify(p); }

  /* B3-17: oversized files never reach JSON.parse (shell rejects first). */
  var MAX_IMPORT_CHARS = 5000000;
  function checkImportSize(raw) {
    if (typeof raw !== "string" || raw.length > MAX_IMPORT_CHARS) {
      throw new Error("Backup too large — maximum 5 MB");
    }
  }

  /* B5-06: parse+save a backup; unmigratable bytes salvage like load(). */
  function importRaw(raw) {
    checkImportSize(raw);
    var m = migrate(raw);
    if (m && m.__future) throw new Error("Backup is from a newer version of the app");
    if (!m) {
      var s = salvage(raw);
      if (s.recovered > 0) {
        var saved = emptyPayload();
        saved.liftHistory = s.liftHistory;
        saved.sessionLog = s.sessionLog;
        saved = normalize(saved);
        save(saved);
        Object.defineProperty(saved, "salvaged", { value: { recovered: s.recovered, dropped: s.dropped }, configurable: true }); // ephemeral (v377)
        return saved;
      }
      throw new Error("Not a valid Gym backup");
    }
    save(m);
    return m;
  }

  /* ── per-lift history: append or replace today's entry in place ─────────── */
  function pushHistory(p, d, i, entry) {
    if (!p.liftHistory) p.liftHistory = {};
    var k = d + ":" + i, arr = p.liftHistory[k] || (p.liftHistory[k] = []);
    arr.push(entry);
    while (arr.length > HISTORY_MAX) arr.shift();
    return arr;
  }
  /* arr's newest entry: dated the live session AND banked by it (unsigned =
     pre-v365 legacy, still ownable; another same-day session's sid is not). */
  function ownToday(arr, p) {
    var e = arr && arr.length ? arr[arr.length - 1] : null;
    return !!(e && e.date === sessionDate(p) && (e.sid == null || e.sid === (p && p.active && p.active.id)));
  }
  /** Upsert today's entry for one lift (extra sets / edits replace it; another
      session's sid stamp appends instead — v365). */
  function upsertHistory(p, d, i, entry) {
    if (!p.liftHistory) p.liftHistory = {};
    var k = d + ":" + i, arr = p.liftHistory[k] || (p.liftHistory[k] = []);
    var last = arr.length ? arr[arr.length - 1] : null;
    if (last && last.date === entry.date && (last.sid == null || last.sid === entry.sid)) arr[arr.length - 1] = entry;
    else arr.push(entry);
    while (arr.length > HISTORY_MAX) arr.shift();
    return arr;
  }
  /* v386: the ONE banked-entry builder (finish + roll call it, so a rolled
     session banks byte-identically). Deps injected per call (store loads
     before stats): progressMetric/topSet from app, deloadSets from
     program.js. Deload judged at the SESSION date, never the wall clock.
     Below-target lifts stamp partial (progression excludes; volume keeps). */
  function bankEntry(p, e, s, deps) {
    if (!p || !e || !s || !Array.isArray(s.sets) || !s.sets.length) return null;
    if (!deps || !deps.progressMetric || !deps.topSet || !deps.deloadSets) return null;
    var sessDate = sessionDate(p), bw = p.bodyweight;
    var deload = deloadActive(p, sessDate);
    var target = deload ? deps.deloadSets(e) : e.s;
    var val = s.swapAlt ? { bw: false, assist: false } : { bw: !!e.bw, assist: !!e.assist };
    var top = deps.topSet(s.sets, function (l, r) {
      return deps.progressMetric(l, r, { bw: val.bw, assist: val.assist, bodyweight: bw });
    });
    if (!isObj(top)) top = s.sets[s.sets.length - 1];
    if (!isObj(top)) top = {};
    var hit = false, j;
    for (j = 0; j < s.sets.length; j++) {
      var st = isObj(s.sets[j]) ? s.sets[j] : { reps: 0, rir: 0 };
      if (st.reps >= e.top && st.rir >= e.rir) hit = true;
    }
    var entry = {
      date: sessDate, load: top.load, reps: top.reps, rir: top.rir,
      hitTop: hit, setsDone: s.sets.length,
      sets: s.sets.map(function (x2) {
        x2 = isObj(x2) ? x2 : {};
        var o = { load: x2.load, reps: x2.reps, rir: x2.rir };
        if (typeof x2.t === "number") o.t = x2.t;
        if (x2.edited) o.edited = true;
        return o;
      }),
      bw: val.bw, exId: e.id
    };
    if (val.assist) entry.assist = true;
    if ((val.bw || val.assist) && typeof bw === "number" && bw > 0) entry.bwKg = bw;
    if (s.swapAlt) entry.swap = s.swapAlt;
    if (deload) entry.deload = true;
    if (p.active) entry.sid = p.active.id;
    if (typeof target === "number" && s.sets.length < target) entry.partial = true;
    return entry;
  }
  /* Bank every lift of a closing session (finish + roll share this);
     skips old:/exId mismatches; same-sid upserts stay idempotent. */
  function bankSessionLifts(p, DAYS, deps) {
    var n = 0;
    if (!p || !DAYS || !p.state) return 0;
    for (var k in p.state) if (Object.prototype.hasOwnProperty.call(p.state, k)) {
      var parts = k.split(":"), ex, rec;
      if (parts.length !== 2) continue;
      var d = parts[0], i = parseInt(parts[1], 10);
      if (!DAYS[d] || !DAYS[d].ex[i]) continue;
      ex = DAYS[d].ex[i]; rec = p.state[k];
      if (!rec || rec.exId !== ex.id) continue;
      var entry = bankEntry(p, ex, rec, deps);
      if (!entry) continue;
      upsertHistory(p, d, i, entry); n++;
    }
    return n;
  }
  /** True when the lift's newest history entry is today's and ownable. */
  function hasTodayEntry(p, d, i) {
    return ownToday(p.liftHistory && p.liftHistory[d + ":" + i], p);
  }
  /** Drop the lift's history entry when it is today's and ownable. */
  function removeTodayEntry(p, d, i) {
    var arr = p.liftHistory && p.liftHistory[d + ":" + i];
    if (ownToday(arr, p)) arr.pop();
  }
  /** Newest history entry for a lift, or null. */
  function lastEntry(p, d, i) {
    var arr = p.liftHistory && p.liftHistory[d + ":" + i];
    return arr && arr.length ? arr[arr.length - 1] : null;
  }
  /** Copy of the lift's history, or its last `n` entries. */
  function series(p, d, i, n) {
    var arr = (p.liftHistory && p.liftHistory[d + ":" + i]) || [];
    return n ? arr.slice(Math.max(0, arr.length - n)) : arr.slice();
  }
  /** Remove the newest history entry for a lift; no-op when empty. */
  function popHistory(p, d, i) {
    var arr = p.liftHistory && p.liftHistory[d + ":" + i];
    if (arr && arr.length) arr.pop();
  }

  /* ── session lifecycle: `active` is the live workout; `sessionLog`
     keeps finished ones. History stays the per-lift index. ── */
  function activeHasData(p) {
    var st = (p && p.state) || {}, k, rec;
    for (k in st) if (Object.prototype.hasOwnProperty.call(st, k)) {
      rec = st[k];
      if (rec && ((rec.done || 0) > 0 || (Array.isArray(rec.sets) && rec.sets.length > 0))) return true;
    }
    return false;
  }
  /** Stamp the session's start/pause clock if it has not started yet. */
  function startSessionClock(p, now) {
    if (!p.active) p.active = emptySession(p.cur || todayDay());
    var ts = now || Date.now();
    if (!p.active.startedAt) p.active.startedAt = ts;
    if (!p.active.runningSince) p.active.runningSince = ts;
    p.active.status = "active";
    p.active.endedAt = null;
    return p.active;
  }
  /** Freeze the clock without ending the session (pause). */
  function pauseSessionClock(p, now) {
    var a = p && p.active;
    if (!a || !a.runningSince) return a;
    var ts = now || Date.now();
    a.accSec = (a.accSec || 0) + Math.max(0, ts - a.runningSince) / 1000;
    a.runningSince = null;
    return a;
  }
  /** Whole seconds the active session has accrued, running time included.
      Clamped to ACC_SEC_MAX so an interrupted, never-closed session cannot
      report a day-long workout (B5-09). */
  function sessionElapsedSec(p, now) {
    var a = p && p.active;
    if (!a) return 0;
    var total = a.accSec || 0;
    if (a.runningSince) total += Math.max(0, (now || Date.now()) - a.runningSince) / 1000;
    return clampCount(Math.round(total), ACC_SEC_MAX);
  }
  /** Close the current session and append its snapshot to the log. */
  function finalizeSession(p, now) {
    if (!p.active) return null;
    var a = p.active, ts = now || Date.now(), k;
    if (a.runningSince) { a.accSec = (a.accSec || 0) + Math.max(0, ts - a.runningSince) / 1000; a.runningSince = null; }
    var existing = null, i;
    for (i = 0; i < (p.sessionLog || []).length; i++) if (p.sessionLog[i].id === a.id) existing = p.sessionLog[i];
    if (!activeHasData(p) && !existing) { a.endedAt = ts; a.status = "complete"; return null; }
    var started = a.startedAt || ts;
    /* the 8 h ceiling applies on the live path too, not just at load time */
    var durationSec = clampCount(Math.round(a.accSec || 0), ACC_SEC_MAX);
    var lifts = {}, rec;
    for (k in (p.state || {})) if (Object.prototype.hasOwnProperty.call(p.state, k)) {
      rec = p.state[k];
      if (rec && ((rec.done || 0) > 0 || (Array.isArray(rec.sets) && rec.sets.length > 0))) {
        lifts[k] = { done: rec.done || 0, sets: (rec.sets || []).slice() };
      }
    }
    var entry = {
      id: a.id, date: a.date, day: a.day, startedAt: started, endedAt: ts,
      durationSec: durationSec, status: "complete", lifts: lifts
    };
    if (existing) {
      for (k in entry) existing[k] = entry[k];
    } else {
      if (!p.sessionLog) p.sessionLog = [];
      p.sessionLog.push(entry);
      while (p.sessionLog.length > SESSION_MAX) p.sessionLog.shift();
    }
    a.endedAt = ts; a.status = "complete";
    return entry;
  }
  /** Clear set progress for a fresh workout while keeping working loads. */
  function startSession(p, day, now) {
    var d = validDay(day) ? day : todayDay(), k, rec;
    for (k in (p.state || {})) if (Object.prototype.hasOwnProperty.call(p.state, k)) {
      rec = p.state[k];
      if (!rec) continue;
      rec.done = 0; rec.topHits = 0; rec.lastRir = null; rec.sets = [];
    }
    p.active = emptySession(d, dateKey(now ? new Date(now) : new Date()));
    p.cur = d; p.idx = 0;
    return p.active;
  }
  /** On a new calendar day, close the old session and start today's.
      `bank` {DAYS, deps} (v386) banks the stale session's sets into
      liftHistory first; without it the roll behaves exactly as before. */
  function rollSession(p, day, now, bank) {
    var ts = now || Date.now(), today = dateKey(new Date(ts));
    if (!p.active) { p.active = emptySession(day || p.cur || todayDay(), today); return p; }
    if (p.active.date !== today) {
      if (bank && bank.DAYS && bank.deps && (p.active.status !== "complete" || activeHasData(p))) bankSessionLifts(p, bank.DAYS, bank.deps);
      if (p.active.status !== "complete" || activeHasData(p)) finalizeSession(p, ts);
      startSession(p, validDay(day) ? day : todayDay(), ts);
      /* B6-09: the rolled session clears an expired deload flag. */
      if (p.deloadSince && !deloadActive(p, today)) p.deloadSince = null;
    }
    return p;
  }

  /* B6-09: true while deloadSince is set and <7 whole days passed (day 6 active). Pure. */
  function deloadActive(p, now) {
    var since = p && validDate(p.deloadSince) ? parseDay(p.deloadSince) : null;
    if (!since) return false;
    var today = typeof now === "string" ? parseDay(now) : parseDay(dateKey(now ? new Date(now) : new Date()));
    if (!today) return false;
    var days = Math.round((today.getTime() - since.getTime()) / 86400000);
    return days >= 0 && days < 7;
  }

  /* ── backup bookkeeping ── */
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : null;
  }
  /** True when history or state carries any recorded progress. */
  function hasData(p) {
    var lh = (p && p.liftHistory) || {}, st = (p && p.state) || {}, k;
    for (k in lh) if (Object.prototype.hasOwnProperty.call(lh, k) && lh[k] && lh[k].length) return true;
    for (k in st) if (Object.prototype.hasOwnProperty.call(st, k) && isObj(st[k]) && (st[k].done || 0) > 0) return true;
    return false;
  }
  /** Record that a full export happened today. */
  function markBackup(p) { p.lastBackup = dateKey(); return p.lastBackup; }
  /** Whole days since the last export, or null when never backed up. */
  function backupAgeDays(p, now) {
    var last = parseDay(p && p.lastBackup);
    if (!last) return null;
    var today = typeof now === "string" ? parseDay(now) : parseDay(dateKey(now ? new Date(now) : new Date()));
    if (!today) today = parseDay(dateKey(new Date()));
    return Math.max(0, Math.round((today.getTime() - last.getTime()) / 86400000));
  }
  /** True when there is data and it is overdue for a backup (default 7 days). */
  function backupDue(p, days) {
    days = typeof days === "number" ? days : 7;
    if (!hasData(p)) return false;
    var age = backupAgeDays(p);
    return age === null || age >= days;
  }

  /* ── merge-on-import: union history by date, keep the fuller state record ── */
  /** Merge a backup into the current payload (never discards current data).
     Optional `stats` object ({added, collisions}) receives merge counts (B3-19). */
  function mergePayload(base, incoming, stats) {
    var inc = isObj(stats) ? stats : null;
    var out = JSON.parse(JSON.stringify(base || emptyPayload()));
    out.state = isObj(out.state) ? out.state : {};
    out.liftHistory = isObj(out.liftHistory) ? out.liftHistory : {};
    out.sessionLog = Array.isArray(out.sessionLog) ? out.sessionLog : [];
    stripUnsafeKeys(out.state);
    stripUnsafeKeys(out.liftHistory);

    var incState = isObj(incoming && incoming.state) ? incoming.state : {}, k;
    for (k in incState) if (own(incState, k) && !unsafeKey(k)) {
      var mine = own(out.state, k) ? out.state[k] : null, theirs = incState[k];
      if (!isObj(theirs)) continue;            // a null record carries nothing
      var mineScore = progressScore(mine), theirsScore = progressScore(theirs);
      if (!mine || theirsScore > mineScore || (theirsScore === mineScore && mineScore === 0 && !swapIntent(mine))) {
        out.state[k] = JSON.parse(JSON.stringify(theirs));
      }
    }

    var incHist = isObj(incoming && incoming.liftHistory) ? incoming.liftHistory : {}, k2;
    /* count whole workout dates, not per-lift rows: a date already logged
       locally is a collision even under a lift key that was empty before. */
    var localDates = Object.create(null), inDates = Object.create(null), kd;
    for (kd in out.liftHistory) if (own(out.liftHistory, kd) && Array.isArray(out.liftHistory[kd])) {
      out.liftHistory[kd].forEach(function (e) { if (e && e.date) localDates[e.date] = 1; });
    }
    out.sessionLog.forEach(function (s) { if (s && s.status === "complete" && s.date) localDates[s.date] = 1; });
    for (kd in incHist) if (own(incHist, kd) && !unsafeKey(kd) && Array.isArray(incHist[kd])) {
      incHist[kd].forEach(function (e) { if (e && e.date && !unsafeKey(e.date)) inDates[e.date] = 1; });
    }
    (Array.isArray(incoming && incoming.sessionLog) ? incoming.sessionLog : []).forEach(function (s) {
      if (s && s.status === "complete" && s.date && !unsafeKey(s.date)) inDates[s.date] = 1;
    });
    for (k2 in incHist) if (own(incHist, k2) && !unsafeKey(k2)) {
      var seen = Object.create(null);
      var existing = own(out.liftHistory, k2) && Array.isArray(out.liftHistory[k2]) ? out.liftHistory[k2] : [];
      var added = own(incHist, k2) && Array.isArray(incHist[k2]) ? incHist[k2] : [];
      function keep(e, fromIncoming) {
        if (!e || typeof e !== "object") return;
        var dk = (e.date || (e.load + ":" + e.reps + ":" + e.rir + ":" + e.setsDone)) + "|" + (e.sid || "");
        if (unsafeKey(dk)) return;
        var prev = seen[dk];
        /* same-date+session collision: keep the fuller entry, never blindly clobber */
        if (!prev) {
          seen[dk] = e;
        } else {
          if ((e.setsDone || (e.sets || []).length) > (prev.setsDone || (prev.sets || []).length)) seen[dk] = e;
        }
      }
      existing.forEach(function (e) { keep(e, false); });
      added.forEach(function (e) { keep(e, true); });
      var arr = Object.keys(seen).map(function (dk) { return seen[dk]; });
      arr.sort(function (x, y) { return String(x.date || "").localeCompare(String(y.date || "")); });
      while (arr.length > HISTORY_MAX) arr.shift();
      out.liftHistory[k2] = arr;
    }

    /* session log: union by id, keep the longer duration */
    var byId = Object.create(null);
    out.sessionLog.concat(Array.isArray(incoming && incoming.sessionLog) ? incoming.sessionLog : []).forEach(function (s) {
      if (!isObj(s)) return;
      var id = s.id || (s.date + ":" + s.day);
      if (unsafeKey(id)) return;
      if (!byId[id] || (s.durationSec || 0) > (byId[id].durationSec || 0)) byId[id] = s;
    });
    out.sessionLog = Object.keys(byId).map(function (id) { return byId[id]; })
      .sort(function (x, y) { return String(x.date || "").localeCompare(String(y.date || "")); });
    if (out.sessionLog.length > SESSION_MAX) out.sessionLog = out.sessionLog.slice(-SESSION_MAX);

    /* B6-03: a set local bodyweight wins; adopt the incoming one only while the
       local flag says unset (legacy incoming: derive from ≠ 165). */
    var ib = incoming && incoming.bodyweight;
    if (out.bodyweightSet !== true && typeof ib === "number" && isFinite(ib) && ib > 0 && ib <= BODYWEIGHT_MAX) {
      out.bodyweight = ib;
      out.bodyweightSet = typeof incoming.bodyweightSet === "boolean" ? incoming.bodyweightSet : ib !== 165;
    }
    out.v = CURRENT;
    if (!out.lastBackup && incoming && incoming.lastBackup) out.lastBackup = incoming.lastBackup;
    if (inc) {
      inc.added = 0; inc.collisions = 0;
      for (kd in inDates) if (own(inDates, kd)) {
        if (localDates[kd]) inc.collisions++; else inc.added++;
      }
    }
    return normalize(out);
  }

  /* v401: importMerge's parse phase, split out so the shell can validate
     BEFORE abandoning live edit state (U17/U22/U28). Pure.                */
  function prepareMerge(raw) {
    checkImportSize(raw);
    var m = migrate(raw);
    if (m && m.__future) throw new Error("Backup is from a newer version of the app");
    if (!m) {
      var s = salvage(raw);
      if (s.recovered > 0) {
        m = emptyPayload();
        m.liftHistory = s.liftHistory;
        m.sessionLog = s.sessionLog;
        m = normalize(m);
        Object.defineProperty(m, "salvaged", { value: { recovered: s.recovered, dropped: s.dropped }, configurable: true });
        return m;
      }
      throw new Error("Not a valid Gym backup");
    }
    return m;
  }

  /** Merge a backup into the current payload (never discards current data).
      B5-06: unparseable bytes salvage like importRaw; the result carries a
      `salvaged` marker.                                                  */
  function importMerge(base, raw, stats) {
    var m = prepareMerge(raw);
    var merged = mergePayload(base, m, stats);
    save(merged);
    if (m.salvaged) Object.defineProperty(merged, "salvaged", { value: m.salvaged, configurable: true });
    return merged;
  }

  /* ── stable identity: re-home day:index records after a program reorder ──
     (records follow their stamped exId; BACKLOG N20).                         */
  function reconcile(p, DAYS) {
    if (!p || !DAYS) return p;
    var idKey = Object.create(null), d, i, list, e, k, hk, arr, j, target, en;
    for (d in DAYS) if (Object.prototype.hasOwnProperty.call(DAYS, d)) {
      list = DAYS[d].ex;
      for (i = 0; i < list.length; i++) { e = list[i]; if (e && e.id) idKey[e.id] = d + ":" + i; }
    }
    p.state = isObj(p.state) ? p.state : {};
    p.liftHistory = isObj(p.liftHistory) ? p.liftHistory : {};

    var newState = {};
    for (k in p.state) if (Object.prototype.hasOwnProperty.call(p.state, k)) {
      var rec = p.state[k];
      /* N20: a record whose stamped exId retired follows its id to a retired
         key; without an exId it stays put. */
      target = rec && rec.exId ? (idKey[rec.exId] || "old:" + rec.exId) : k;
      if (newState[target]) {
        var a = newState[target], b = rec;
        newState[target] = progressScore(b) > progressScore(a) ? b : a; // fuller record wins, as mergePayload scores it
      } else newState[target] = rec;
    }
    p.state = newState;

    var newHist = {};
    for (hk in p.liftHistory) if (Object.prototype.hasOwnProperty.call(p.liftHistory, hk)) {
      arr = p.liftHistory[hk] || [];
      /* per-entry routing: each entry follows its own exId; retired lands on
         "old:" + id. No exId → stays put. */
      for (j = 0; j < arr.length; j++) {
        en = arr[j];
        target = en && en.exId ? (idKey[en.exId] || "old:" + en.exId) : hk;
        (newHist[target] = newHist[target] || []).push(en);
      }
    }
    for (k in newHist) if (Object.prototype.hasOwnProperty.call(newHist, k)) {
      var seen = Object.create(null);
      newHist[k].forEach(function (en) {
        if (!en) return;
        var dk = (en.date || (en.load + ":" + en.reps + ":" + en.rir + ":" + en.setsDone)) + "|" + (en.sid || "");
        if (unsafeKey(dk)) return;
        var prev = seen[dk]; // fuller entry wins a same-date, same-session collision
        if (!prev || (en.setsDone || (en.sets || []).length) > (prev.setsDone || (prev.sets || []).length)) seen[dk] = en;
      });
      var merged = Object.keys(seen).map(function (dk) { return seen[dk]; });
      merged.sort(function (x, y) { return String(x.date || "").localeCompare(String(y.date || "")); });
      while (merged.length > HISTORY_MAX) merged.shift();
      newHist[k] = merged;
    }
    p.liftHistory = newHist;
    return p;
  }

  /** Reopen the active session after a reset/restart so it can be finished again. */
  function reopenSession(p) {
    if (!p || !p.active) return p;
    p.active.status = "active";
    p.active.endedAt = null;
    if (Array.isArray(p.sessionLog)) p.sessionLog = p.sessionLog.filter(function (s) { return s.id !== p.active.id; });
    return p;
  }

  /* true when the trailing entry mirrors the lift's current sets (this
     session banked them). A signed foreign entry is never banked here (v366);
     unsigned legacy keeps the sets heuristic. */
  function bankedSnapshot(arr, rec, p) {
    if (!arr || !arr.length || !rec) return false;
    var e = arr[arr.length - 1];
    if (!e) return false;
    if (ownToday(arr, p)) return true;
    if (e.sid != null) return false;
    if (!Array.isArray(e.sets) || !Array.isArray(rec.sets) || !rec.sets.length || e.sets.length !== rec.sets.length) return false;
    for (var j = 0; j < rec.sets.length; j++) {
      var a = e.sets[j], b = rec.sets[j];
      if (!a || a.load !== b.load || a.reps !== b.reps || a.rir !== b.rir) return false;
    }
    return true;
  }

  /* clear one lift's finished sets, keeping the working load / reps / RIR.
     Its trailing history snapshot is dropped so a redo replaces it.        */
  function resetLift(p, d, i) {
    var k = d + ":" + i, rec = p.state && p.state[k];
    var arr = p.liftHistory && p.liftHistory[k], banked = rec && bankedSnapshot(arr, rec, p);
    if (rec) { rec.done = 0; rec.topHits = 0; rec.lastRir = null; rec.sets = []; }
    if (banked) arr.pop();
    if (!p.active || p.active.status !== "complete") reopenSession(p);
  }

  /* clear every lift's finished sets for one day, keeping loads + earlier history */
  function resetDay(p, d) {
    var prefix = d + ":", k;
    if (p.state) {
      for (k in p.state) {
        if (p.state.hasOwnProperty(k) && k.indexOf(prefix) === 0) {
          var rec = p.state[k];
          if (!rec) continue;                   // null record: nothing to clear
          var arr = p.liftHistory && p.liftHistory[k], banked = bankedSnapshot(arr, rec, p);
          if (banked) arr.pop();
          rec.done = 0; rec.topHits = 0; rec.lastRir = null; rec.sets = [];
        }
      }
    }
    if (!p.active || p.active.status !== "complete") reopenSession(p);
  }

  /** "YYYY-MM-DD" for a Date, defaulting to now. */
  function dateKey(dt) {
    dt = dt || new Date();
    return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  }

  /* the live workout's date: a session crossing midnight keeps banking
     into its start day, so lifts never split across two dates. */
  function sessionDate(p) {
    return p && isObj(p.active) && validDate(p.active.date) ? p.active.date : dateKey();
  }

  return {
    CURRENT: CURRENT, STORE: STORE, LEGACY: LEGACY, THEME_KEY: THEME_KEY,
    HISTORY_MAX: HISTORY_MAX, SESSION_MAX: SESSION_MAX,
    SETS_MAX: SETS_MAX, DONE_MAX: DONE_MAX, ACC_SEC_MAX: ACC_SEC_MAX,
    emptyPayload: emptyPayload, emptySession: emptySession, migrate: migrate, load: load, save: save,
    lastLoadError: lastLoadError, quarantineRaw: quarantineRaw, futureRaw: futureRaw, salvage: salvage, snapshot: snapshot, readSnapshot: readSnapshot,
    exportPayload: exportPayload, importRaw: importRaw,
    pushHistory: pushHistory, upsertHistory: upsertHistory, bankEntry: bankEntry, bankSessionLifts: bankSessionLifts, hasTodayEntry: hasTodayEntry,
    removeTodayEntry: removeTodayEntry, lastEntry: lastEntry, series: series, popHistory: popHistory,
    activeHasData: activeHasData, startSessionClock: startSessionClock, pauseSessionClock: pauseSessionClock,
    sessionElapsedSec: sessionElapsedSec,
    finalizeSession: finalizeSession, startSession: startSession, rollSession: rollSession, reopenSession: reopenSession,
    resetLift: resetLift, resetDay: resetDay, bankedSnapshot: bankedSnapshot,
    markBackup: markBackup, backupAgeDays: backupAgeDays, backupDue: backupDue, hasData: hasData,
    mergePayload: mergePayload, importMerge: importMerge, prepareMerge: prepareMerge, reconcile: reconcile,
    deloadActive: deloadActive,
    todayDay: todayDay, actualDay: actualDay, validDay: validDay, validDate: validDate,
    dateKey: dateKey, sessionDate: sessionDate, savedAtOf: savedAtOf, storedSavedAt: storedSavedAt
  };
});
