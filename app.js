/* ── controller: DOM wiring + render; logic lives in program/store/timer ─ */
(function () {
  "use strict";

  var DAYS = Gym.DAYS, fmt = Gym.fmt, esc = Gym.esc,
      getLift = Gym.getLift, suggestLoad = Gym.suggestLoad, stallLoad = Gym.stallLoad,
      qualifies = Gym.qualifies, countsForProgression = Gym.countsForProgression,
      planFor = Gym.planFor, progressMetric = Gym.progressMetric,
      restDuration = Gym.restDuration,
      deloadSets = Gym.deloadSets, deloadLoad = Gym.deloadLoad, deloadActive = Gym.deloadActive,
      Machine = Gym, Stats = Gym, Rest = Gym;
  /* Split toggle: applySplit() rebuilds the day set from payload.split. */
  var DAY_KEYS = ["fri", "sat", "sun"];
  var DAY_LIFTS = {}, DAY_LABEL = {};
  var DAY_SHORT = { fri: "Fri", sat: "Sat", sun: "Sun", mon: "Mon" };
  function splitMode() { return payload && payload.split === "4" ? "4" : "3"; }
  function applySplit(p) {
    var src = p || payload;
    DAYS = src && src.split === "4" ? Gym.DAYS4 : Gym.DAYS;
    DAY_KEYS = Object.keys(DAYS);
    DAY_LIFTS = {}; DAY_LABEL = {};
    DAY_KEYS.forEach(function (d) { DAY_LIFTS[d] = DAYS[d].ex.length; DAY_LABEL[d] = DAY_SHORT[d]; });
  }
  /* active.day must be a day of the active program set. */
  function rehomeSessionDay() {
    if (!payload || !payload.active || DAYS[payload.active.day]) return;
    var best = "", bestN = 0, d, i, n, rec;
    for (d in DAYS) if (Object.prototype.hasOwnProperty.call(DAYS, d)) {
      n = 0;
      for (i = 0; i < DAYS[d].ex.length; i++) { rec = payload.state && payload.state[d + ":" + i]; if (rec && (rec.done || 0) > 0) n++; }
      if (n > bestN) { bestN = n; best = d; }
    }
    payload.active.day = best || Gym.todayDay(splitMode());
  }
  function dayMins(d, cal) { return Gym.dayMins(d, cal, DAYS); }
  function dayMinsLeft(d, state, cal) { return Gym.dayMinsLeft(d, state, cal, DAYS); }
  function firstOpenLift(d, state, from, target) { return Gym.firstOpenLift(d, state, from, target, DAYS); }

  /* ── state ── */
  var payload, cur, idx, view = "day", hintText = "", hintGood = false, planMsg = "";

  function st(d, i) { return getLift(payload.state, d, i, DAYS[d].ex[i]); }
  function ex() { return DAYS[cur].ex[idx]; }
  function curSt() { return st(cur, idx); }
  /* B6-09: deload-reduced set targets, else programme s. */
  function effSets(e) { return deloadActive(payload) ? deloadSets(e) : e.s; }
  /** First open lift of the day for the effective (deload-aware) target. */
  function firstOpen(from) { return firstOpenLift(cur, payload.state, from, effSets); }
  /* N6/N10: learned pace from timed sessions (>=3), outside payload. */
  var CALIB_KEY = "gym-calibration";
  function learnedCal() {
    try { var c = JSON.parse(localStorage.getItem(CALIB_KEY) || "null"); return c && typeof c === "object" ? c : null; }
    catch (e) { return null; }
  }
  function calOpts() {
    var c = learnedCal();
    /* only calibration()'s own contract (0–1200 / 5–40, finite) is accepted */
    return {
      stretch: c && typeof c.warmupSec === "number" && isFinite(c.warmupSec) && c.warmupSec >= 0 && c.warmupSec <= 1200 ? c.warmupSec : Gym.STRETCH_SECS,
      setup: c && typeof c.overheadSec === "number" && isFinite(c.overheadSec) && c.overheadSec >= 5 && c.overheadSec <= 40 ? c.overheadSec : Gym.SETUP_SECS,
      /* B6-09: deload week cuts sets — estimate must agree. */
      deload: deloadActive(payload)
    };
  }
  function refreshCalibration() {
    var c = Stats.calibration(payload, DAYS, {
      setSecs: Gym.SET_SECS, setupSeed: Gym.SETUP_SECS,
      restSecs: function (e, prev) { return restDuration(e.rest, prev ? prev.rir : 2); },
      rampSecs: function (e, load, isFirst) { var r = Gym.rampFor(e, load, isFirst); return r ? r.secs : 0; }
    });
    try {
      if (c) localStorage.setItem(CALIB_KEY, JSON.stringify({ warmupSec: c.warmupSec, overheadSec: c.overheadSec, sessions: c.sessions, at: Date.now() }));
      else localStorage.removeItem(CALIB_KEY);
    } catch (e) {}
    renderCalib();
  }
  function renderCalib() {
    var info = document.getElementById("calibInfo");
    if (!info) return;
    var c = learnedCal();
    var warm = c && typeof c.warmupSec === "number" && isFinite(c.warmupSec) && c.warmupSec >= 0 && c.warmupSec <= 1200;
    var over = c && typeof c.overheadSec === "number" && isFinite(c.overheadSec) && c.overheadSec >= 5 && c.overheadSec <= 40;
    if (c && c.sessions >= 3 && (warm || over)) {
      var parts = [];
      if (warm) parts.push("warm-up ~" + Math.round(c.warmupSec) + "s");
      if (over) parts.push("per-set overhead ~" + c.overheadSec + "s");
      info.textContent = "Clock learning (from " + c.sessions + " timed sessions): " + parts.join(" · ");
    } else info.textContent = "Clock learning: starter values until 3 timed sessions.";
    info.hidden = false;
  }
  /* resolve a lift id to its working load (state first, program fallback) */
  function loadForId(id) {
    for (var d in DAYS) {
      var list = DAYS[d].ex;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) { var r = st(d, i); return r.load > 0 ? r.load : list[i].load; }
      }
    }
    return null;
  }
  function rampText(ramp) {
    return (ramp.kind === "full" ? "Ramp: " : ramp.kind === "feeler" ? "Feeler: " : "Warm-up: ") + ramp.steps.map(function (s2) { return s2.load + "×" + s2.reps; }).join(" · ");
  }
  /* B6-10: progression-read filter (excl. swaps, deloads, partials). */
  function progressionEntry(e) { return countsForProgression(e) && !e.deload && !Stats.isPartialEntry(e); }

  /* bodyweight-aware metric: total system weight (dip plate always up). */
  function metricFor(e, load, reps) {
    return progressMetric(load, reps, { bw: !!(e && e.bw), assist: !!(e && e.assist), bodyweight: payload && payload.bodyweight });
  }
  /* swap-aware metric for LIVE sets (liftValuation rule; BACKLOG v151). */
  function metricForLive(e, s, load, reps) {
    var val = liftValuation(e, s);
    return progressMetric(load, reps, { bw: val.bw, assist: val.assist, bodyweight: payload && payload.bodyweight });
  }
  /* bw at the weight in force when banked (v413 BACKLOG). */
  function bwFor(entry) {
    return Stats.resolveBodyweight(entry, payload && payload.bodyweight);
  }
  function metricForEntry(e, entry, load, reps) {
    var fl = Stats.metricFlags(entry, e);
    return progressMetric(load, reps, { bw: fl.bw, assist: fl.assist, bodyweight: bwFor(entry) });
  }
  /** Highest-value set for the lift's metric; `entry` supplies its banked weight. */
  function topSetOf(e, sets, entry) {
    if (entry && typeof entry.bwKg === "number" && isFinite(entry.bwKg) && entry.bwKg > 0) {
      return Stats.topSet(sets, function (l, r) { return metricForEntry(e, entry, l, r); });
    }
    return Stats.topSet(sets, function (l, r) { return metricFor(e, l, r); });
  }
  /* Bank the whole set array (v386: store.bankEntry builds; finish forces). */
  function bankDeps() { return { progressMetric: progressMetric, topSet: Stats.topSet, deloadSets: deloadSets }; }
  function bankLift(d, i, force) {
    var e = DAYS[d].ex[i], s = st(d, i);
    if (!s.sets || !s.sets.length || (!force && s.done < effSets(e))) return;
    var entry = Gym.bankEntry(payload, e, s, bankDeps());
    if (entry) Gym.upsertHistory(payload, d, i, entry);
  }
  /* v386: rollSession's bank bundle — resolved at call time. */
  function rollBank() { return { DAYS: DAYS, deps: bankDeps() }; }

  /* immediate saves; steppers coalesce during press-and-hold */
  var saveTimer = null, saveDirty = false, saveFailed = false, dataWarn = null, saveBarMsg = "";
  /* v389: our stamp; storage newer = another page wrote. */
  var lastSavedAt = 0, staleSaved = false;
  function adoptStoredStamp() { lastSavedAt = Gym.storedSavedAt() || 0; }
  /* storage newer than ours: refuse the write */
  function storageNewer() { var s = Gym.storedSavedAt(); return s !== null && s > lastSavedAt; }
  function syncSaveBar() {
    if (!saveBar) return;
    /* one-shot note here */
    if (saveBarMsg) {
      saveBar.hidden = false;
      saveBarText.textContent = saveBarMsg; saveBarMsg = "";
      saveBarAction.hidden = true; saveBarDownload.hidden = true;
      return;
    }
    /* write failure outranks warnings (B5-11) */
    if (saveFailed || dataWarn === "save") {
      var le = dataWarn === "salvaged" ? (Gym.lastLoadError() || {}) : null;
      saveBar.hidden = false;
      saveBarText.textContent = "Couldn't save — storage may be full" +
        (le ? " — the " + (le.recovered || 0) + " recovered " + ent(le.recovered || 0) + (le.recovered === 1 ? " is" : " are") + " not saved yet: export now" : "");
      saveBarAction.hidden = false;
      saveBarAction.textContent = "Export";
      saveBarDownload.hidden = !le;
    } else if (staleSaved) {
      /* v389: another tab wrote newer; writes refuse until reload */
      saveBar.hidden = false;
      saveBarText.textContent = "Another tab saved newer data — reload to see it";
      saveBarAction.hidden = false;
      saveBarAction.textContent = "Reload";
      saveBarDownload.hidden = true;
    } else if (dataWarn === "salvaged") {
      var se = Gym.lastLoadError() || {};
      saveBar.hidden = false;
      saveBarText.textContent = "Some saved data was damaged — " + (se.recovered || 0) + " log " + ent(se.recovered || 0) + " recovered, " + (se.dropped || 0) + " couldn't be read — keep the recovered log or download the original.";
      saveBarAction.hidden = false;
      saveBarAction.textContent = "Keep recovered log";
      saveBarDownload.hidden = false;
    } else if (dataWarn === "corrupt") {
      saveBar.hidden = false;
      saveBarText.textContent = "Saved data couldn't be read — showing an empty log. Your original file is kept; download it before doing anything else.";
      saveBarAction.hidden = false;
      saveBarAction.textContent = "Download copy";
      saveBarDownload.hidden = true;
    } else if (dataWarn === "future") {
      saveBar.hidden = false;
      saveBarText.textContent = "Saved data is from a newer version — showing an empty log; original copy kept";
      saveBarAction.hidden = false;
      saveBarAction.textContent = "Download copy";
      saveBarDownload.hidden = true;
    } else {
      saveBar.hidden = true;
      saveBarAction.hidden = false;
      saveBarDownload.hidden = true;
    }
  }
  function persistNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    payload.cur = cur; payload.idx = idx;
    /* v389: refuse fresher-tab overwrite (before save() re-stamps). */
    if (storageNewer()) { staleSaved = true; saveFailed = false; syncSaveBar(); scheduleDischarge(); return; }
    saveFailed = !Gym.save(payload);
    if (!saveFailed) { lastSavedAt = payload.savedAt || lastSavedAt; staleSaved = false; }
    saveDirty = false;
    syncSaveBar();
    scheduleDischarge();
  }
  /* flush only with something to lose */
  function flushSave() { if (saveDirty || saveTimer) persistNow(); }
  function scheduleSave() {
    saveDirty = true;
    payload.cur = cur; payload.idx = idx;
    if (saveTimer) return;
    saveTimer = setTimeout(function () {
      saveTimer = null; payload.cur = cur; payload.idx = idx;
      if (storageNewer()) { staleSaved = true; saveFailed = false; saveDirty = false; syncSaveBar(); scheduleDischarge(); return; }
      saveFailed = !Gym.save(payload);
      if (!saveFailed) { lastSavedAt = payload.savedAt || lastSavedAt; staleSaved = false; }
      saveDirty = false; syncSaveBar(); scheduleDischarge();
    }, 250);
  }
  function commit() { saveDirty = true; persistNow(); }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushSave(); });
  window.addEventListener("pagehide", flushSave);

  var appEl = document.getElementById("app");
  var header = document.getElementById("header");
  var dayView = document.getElementById("dayView");
  var liftView = document.getElementById("liftView");
  var progressView = document.getElementById("progressView");
  var liftList = document.getElementById("liftList");
  var timerBar = document.getElementById("timerBar");
  var restClock = document.getElementById("restTime");
  var restBarFill = document.getElementById("rbarFill");
  var restNext = document.getElementById("restNext");
  var restElapsedEl = document.getElementById("restElapsed");
  var restLive = document.getElementById("restLive");
  var detailsBtn = document.getElementById("detailsBtn");
  var skipBtn = document.getElementById("skipRest");
  var pauseBtn = document.getElementById("pauseRest");
  var undoBtn = document.getElementById("undoBtn");
  var sessBtn = document.getElementById("sessBtn");
  var rirRow = document.getElementById("rirRow");
  var rirHint = document.getElementById("rirHint");
  var menuBtn = document.getElementById("menuBtn");
  var modal = document.getElementById("modal");
  var undoSetBtn = document.getElementById("undoSetBtn");
  var resetLiftBtn = document.getElementById("resetLiftBtn");
  var backupBar = document.getElementById("backupBar");
  var backupBarText = document.getElementById("backupBarText");
  var backupDismissed = false, backupMsg = "";
  var saveBar = document.getElementById("saveBar");
  var saveBarText = document.getElementById("saveBarText");
  var saveBarAction = document.getElementById("saveBarAction");
  var saveBarDownload = document.getElementById("saveBarDownload");
  /* N3: deploy live, old build running; separate from #saveBar. */
  var updateBar = document.getElementById("updateBar");
  var updateBarText = document.getElementById("updateBarText");
  var pendingUpdate = false, pendingReload = false;
  /* the one clean predicate. */
  function pageIsClean() {
    return !saveDirty && !saveTimer && !editingValue && restCtl.view().phase === "idle"
      && editSet < 0 && modal.hidden && summary.hidden;
  }
  /* why Reload can't fire yet — spoken, never silent. */
  function blockReloadCopy() {
    if (updateBarText) updateBarText.textContent = saveFailed
      ? "Can't reload yet — save failed; use the save bar above."
      : "Can't reload yet — another tab saved newer data; reload from the save bar above.";
    if (updateBar) updateBar.hidden = false;
  }
  /* N3 v416: scheduled (setTimeout 0), never sync in-handler. */
  var dischargeTimer = null;
  function scheduleDischarge() {
    if (dischargeTimer) return;
    dischargeTimer = setTimeout(function () { dischargeTimer = null; dischargeReload(); }, 0);
  }
  function dischargeReload() {
    if (!pendingReload || !pageIsClean()) return false;
    if (saveFailed || staleSaved) { pendingReload = false; blockReloadCopy(); return false; }
    pendingReload = false;
    location.reload();
    return true;
  }
  var summary = document.getElementById("summary");
  var editSet = -1, editBackup = null, editSetOrig = null;
  var swapOpen = false; // N14

  /* -- theme -- */
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute("content", t === "light" ? "#f7f7f8" : "#121417"); });
    var b = document.getElementById("themeToggle");
    if (b) b.textContent = t === "light" ? "Theme: Light" : "Theme: Dark";
  }
  function initTheme() {
    var t = null;
    try { var saved = localStorage.getItem(Gym.THEME_KEY); if (saved === "light" || saved === "dark") t = saved; } catch (e) {}
    if (!t) { try { if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) t = "light"; } catch (e) {} }
    applyTheme(t || "dark");
  }
  document.getElementById("themeToggle").onclick = function () {
    var t = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    try { localStorage.setItem(Gym.THEME_KEY, t); } catch (e) {}
    applyTheme(t);
  };

  /* -- visibility: one view + right chrome -- */
  function applyVisibility() {
    var resting = appEl.classList.contains("resting");
    var peek = appEl.classList.contains("show-details");
    var showCurrent = !resting || peek;
    appEl.classList.toggle("progress-mode", view === "progress");
    dayView.style.display = (showCurrent && view === "day") ? "flex" : "none";
    liftView.style.display = (showCurrent && view === "lift") ? "flex" : "none";
    progressView.style.display = (showCurrent && view === "progress") ? "flex" : "none";
    header.style.display = (resting && !peek) ? "none" : "flex";
  }

  /* -- render -- */
  function setNavDisabled() {
    var first = idx === 0, last = idx === DAYS[cur].ex.length - 1;
    document.getElementById("prevLift").disabled = first;
    document.getElementById("nextLift").disabled = last;
  }
  /* ── B6-10: deload nudge — dates only, never stored. */
  function dayNum(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function keyOfNum(ms) { return new Date(ms).toISOString().slice(0, 10); }
  /** Monday of the Mon–Sun week that contains `key`. */
  function weekStartKey(key) {
    var d = dayNum(key);
    if (d === null) return null;
    var dow = new Date(d).getUTCDay();                 // 0 Sun … 6 Sat
    return keyOfNum(d - (dow === 0 ? 6 : dow - 1) * 86400000);
  }
  /** Whole days from `from` to `to`, both "YYYY-MM-DD". */
  function daysBetween(from, to) {
    var a = dayNum(from), b = dayNum(to);
    if (a === null || b === null) return null;
    return Math.round((b - a) / 86400000);
  }
  /** Has any session been recorded in the current Mon–Sun week yet? */
  function loggedThisWeek(today) {
    var start = weekStartKey(today), log = (payload && payload.sessionLog) || [], i, d;
    if (start === null) return false;
    for (i = 0; i < log.length; i++) {
      d = log[i] && log[i].date;
      if (Gym.validDate(d) && d >= start && d <= today) return true;
    }
    return Gym.activeHasData(payload); // sets logged today are already training
  }
  /** 5+ weeks since the last deload ended, and nothing logged this week. */
  function deloadNudgeDue() {
    if (deloadActive(payload)) return false;
    var today = Gym.dateKey(), anchor = null, i, log = (payload && payload.sessionLog) || [];
    if (Gym.validDate(payload && payload.deloadSince)) anchor = keyOfNum(dayNum(payload.deloadSince) + 7 * 86400000);
    else {
      for (i = 0; i < log.length; i++) {
        var d = log[i] && log[i].date;
        if (Gym.validDate(d) && (anchor === null || d < anchor)) anchor = d;
      }
    }
    if (anchor === null) return false;
    return daysBetween(anchor, today) >= 35 && !loggedThisWeek(today);
  }

  /* N24: header day tabs with weekStatus dots. */
  var WEEK_STATE_WORD = { done: "done", today: "today", partial: "partly logged", missed: "missed", upcoming: "upcoming" };
  function renderDayWeek() {
    var wk = Stats.weekStatus(payload, Gym.dateKey(), DAY_LIFTS, DAY_KEYS);
    var cluster = document.getElementById("dayCluster");
    if (cluster) {
      cluster.innerHTML = wk.map(function (w) {
        return '<button type="button" class="daytab ' + w.state + (w.day === cur ? " on" : "") + '"' +
          ' data-day="' + w.day + '" aria-pressed="' + (w.day === cur) + '"' +
          ' aria-label="' + DAY_LABEL[w.day] + ' — ' + (WEEK_STATE_WORD[w.state] || w.state) + '">' +
          '<i class="dwdot" aria-hidden="true"></i>' + DAY_LABEL[w.day] + "</button>";
      }).join("");
      var btns = cluster.querySelectorAll(".daytab");
      for (var b = 0; b < btns.length && b < wk.length; b++) {
        btns[b].onclick = (function (d) { return function () { switchDay(d); var t = cluster.querySelector('.daytab[data-day="' + d + '"]'); if (t) t.focus(); }; })(wk[b].day);
      }
    }
    var sr = document.getElementById("dayWeekSummary");
    if (sr) {
      var spoken = wk.map(function (w) {
        return DAY_LABEL[w.day] + " " + (WEEK_STATE_WORD[w.state] || w.state);
      }).join(", ");
      /* N41: the spoken estimate mirrors the on-screen summary. */
      var list = DAYS[cur].ex, dDone = 0, di;
      for (di = 0; di < list.length; di++) dDone += Math.min(st(cur, di).done, effSets(list[di]));
      sr.textContent = "This week: " + spoken + ". Viewing " + DAY_LABEL[cur] +
        (firstOpen(0) < 0 ? " — workout complete." : " — about " + (dDone > 0 ? dayMinsLeft(cur, payload.state, calOpts()) : dayMins(cur, calOpts())) + " minutes" + (dDone > 0 ? " left" : "") + ".");
    }
  }

  /* v403: print resurrects #dayView — refresh it. */
  window.addEventListener("beforeprint", function () { renderDay(); });

  function renderDay() {
    var list = DAYS[cur].ex, totalDone = 0, totalSets = 0, i, hasHist = false;
    for (i = 0; i < list.length; i++) {
      totalDone += Math.min(st(cur, i).done, effSets(list[i])); totalSets += effSets(list[i]);
      if (!hasHist && Gym.series(payload, cur, i).length) hasHist = true;
    }
    var complete = firstOpen(0) === -1;
    /* B6-09: the deload banner sits above the lift rows for the whole week */
    var deloadBar = document.getElementById("deloadBar");
    if (deloadBar) deloadBar.hidden = !deloadActive(payload);
    document.getElementById("dayTitle").textContent = DAYS[cur].label;
    renderDayWeek();
    var summary = complete
      ? "Workout complete — nice work"
      : list.length + " lifts · " + totalSets + " sets · ~" + (totalDone > 0 ? dayMinsLeft(cur, payload.state, calOpts()) : dayMins(cur, calOpts())) + " min" + (totalDone > 0 ? " left" : "");
    var sessionDay = payload.active && payload.active.day;
    var actualDay = Gym.actualDay(splitMode());
    var dayName = function (d) { return DAYS[d] ? DAYS[d].label.split(" — ")[0] : (DAY_LABEL[d] || d); };
    var prefix = "";
    if (!actualDay) {
      /* B6-02: say which training day this session banks under */
      var td = sessionDay || Gym.todayDay(splitMode());
      prefix = "Off day · logs as " + (DAYS[td] ? DAYS[td].label.split(" — ")[0] : "the next session");
    } else if (sessionDay && sessionDay !== actualDay) {
      prefix = "Training " + dayName(sessionDay) + " today";
    }
    if (sessionDay && cur !== sessionDay) {
      prefix += (prefix ? " · " : "") + "Session is " + dayName(sessionDay);
    }
    if (prefix) summary = prefix + " · " + summary;
    if (planMsg && totalDone === 0) summary += " · " + planMsg; // planning is over once sets are logged
    /* B6-10: nudge only in an empty week */
    if (deloadNudgeDue()) summary += " · 5+ weeks without a deload — start one in the Menu.";
    document.getElementById("daySummary").textContent = summary;
    /* today-band tally (tall Home-Screen canvas): sets done, time left */
    var bandInfo = document.getElementById("bandInfo");
    if (bandInfo) {
      bandInfo.textContent = totalDone + "/" + totalSets + " sets"
        + (complete ? " · done" : " · ~" + (totalDone > 0 ? dayMinsLeft(cur, payload.state, calOpts()) : dayMins(cur, calOpts())) + " min" + (totalDone ? " left" : ""));
    }
    // first-run guidance: one line until the very first set is ever logged
    var firstRun = document.getElementById("firstRunHint");
    if (firstRun) firstRun.hidden = Gym.hasData(payload);
    document.getElementById("planBtn").hidden = !hasHist || complete;

    var firstOpenIdx = firstOpen(0), ad = payload.active && payload.active.day, off = ad && ad !== cur;
    var has = totalDone > 0 || (off && Gym.activeHasData(payload));
    var li = off ? firstOpenLift(ad, payload.state, 0, effSets) : firstOpenIdx;
    var contBtn = document.getElementById("continueBtn");
    if (contBtn) {
      contBtn.hidden = (off ? false : complete) || li < 0 || !has;
      contBtn.textContent = "Continue · Lift " + (li + 1);
    }
    var finBtn = document.getElementById("finishBtn");
    if (finBtn) {
      /* P8: any logged data can finish; only a complete session can't */
      finBtn.hidden = !has || (payload.active && payload.active.status === "complete");
      finBtn.textContent = li < 0 ? "Finish workout" : "Finish partial workout";
    }

    var rows = "";
    list.forEach(function (e, i) {
      var s = st(cur, i), done = s.done >= effSets(e);
      /* B6-07/N14: a swapped row shows the alternate's load, like the lift view. */
      var wl = workingLoad(s);
      var loadTxt = s.swapAlt ? (wl > 0 ? "Load " + wl + " lb" : "start light")
        : e.assist ? (s.load > 0 ? "Help " + s.load + " lb" : "bodyweight")
          : e.load === null ? (s.load > 0 ? "Load " + s.load + (s.guess && !(s.sets || []).length ? " (guess)" : "") : "start light")
            : e.load === 0 ? "bodyweight" : "Load " + s.load;
      var restTxt = fmt(restDuration(e.rest, s.rir));
      rows += '<li class="liftrow' + (done ? " done" : "") + (i === idx ? " now" : "") + '" data-i="' + i + '" tabindex="0">'
        + '<span class="liftstatus">' + (done ? "✓" : "") + '</span>'
        + '<span class="liftmain"><span class="liftname">' + esc(s.swapAlt || e.n) + '</span>'
        + '<span class="liftmeta">' + effSets(e) + '×' + e.r + (e.top > e.r ? "–" + e.top : "") + ' · ' + loadTxt + ' · ' + restTxt + ' rest</span></span>'
        + '<span class="chev">›</span></li>';
    });
    liftList.innerHTML = rows;

    var segs = "";
    list.forEach(function (e, i) {
      var s = st(cur, i);
      var pct = Math.max(0, Math.min(1, s.done / effSets(e)));
      segs += '<span class="pseg"><i style="width:' + (pct * 100) + '%"></i></span>';
    });
    document.getElementById("progressSegs").innerHTML = segs;

    var due = !backupDismissed && Gym.backupDue(payload);
    backupBar.hidden = !due && !backupMsg;
    if (backupMsg) { backupBarText.textContent = backupMsg; backupMsg = ""; }
    else if (due) { var age = Gym.backupAgeDays(payload); backupBarText.textContent = age === null ? "Never backed up — this log lives only on this phone" : "Backup " + age + " day" + (age===1?"":"s") + " old — keep your log safe"; }
  }

  /* history before this session; a complete lift skips its banked entry */
  function priorEntries() {
    var entries = Gym.series(payload, cur, idx).filter(progressionEntry); // swaps and deload weeks don't feed progression
    var s = curSt();
    /* drop the newest only when it IS today's banked entry (v153). */
    var last = entries.length ? entries[entries.length - 1] : null;
    var skip = last && s.done >= effSets(ex()) && last.date === Gym.sessionDate(payload);
    return skip ? entries.slice(0, entries.length - 1) : entries;
  }
  function fmtDate(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
    if (!m) return "";
    return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1] + " " + (+m[3]);
  }
  /* per-set history: what the last session actually did, one compact line */
  function renderPrev(su) {
    var el = document.getElementById("prevLine");
    /* Prev reads newest even for swaps (v408 BACKLOG); suggestion doesn't. */
    var all = Gym.series(payload, cur, idx);
    var newest = all.length ? all[all.length - 1] : null;
    if (newest && newest.swap) {
      el.textContent = "Prev (swap): " + newest.swap + " " + (newest.load > 0 ? newest.load + "×" : "light×") + newest.reps;
      el.hidden = false;
      return;
    }
    if (newest && (newest.deload || Stats.isPartialEntry(newest))) {
      var de = ex(), dtxt;
      /* ND-2: esc'd innerHTML, bounded numbers/fixed words. */
      var prevLoad = function (l) { return esc(loadLabel(l, de)) + (de.assist ? assistSr(l) : ""); };
      if (newest.sets && newest.sets.length) dtxt = newest.sets.map(function (st) { return prevLoad(st.load) + "×" + esc(st.reps); }).join(" · ");
      else dtxt = prevLoad(newest.load) + "×" + esc(newest.reps) + " × " + esc(newest.setsDone || 1) + ((newest.setsDone || 1) === 1 ? " set" : " sets");
      el.innerHTML = "Prev (" + (newest.deload ? "deload" : "partial") + "): " + dtxt;
      el.hidden = false;
      return;
    }
    if (!su || !su.last) { el.hidden = true; return; }
    var e = ex(), txt;
    var prevLoad2 = function (l) { return esc(loadLabel(l, e)) + (e.assist ? assistSr(l) : ""); };
    if (su.last.sets && su.last.sets.length) {
      txt = su.last.sets.map(function (st) { return prevLoad2(st.load) + "×" + esc(st.reps); }).join(" · ");
    } else {
      txt = prevLoad2(su.last.load) + "×" + esc(su.last.reps) + " × " + esc(su.last.setsDone || 1) + ((su.last.setsDone || 1) === 1 ? " set" : " sets");
    }
    el.innerHTML = "Prev: " + txt;
    el.hidden = false;
  }
  function renderSuggest() {
    var line = document.getElementById("suggestLine"), txt = document.getElementById("suggestText"), applyBtn = document.getElementById("applyLoad");
    var pri = priorEntries();
    var last = pri.length ? pri[pri.length - 1] : null;
    var prior = pri.length > 1 ? pri[pri.length - 2] : null;
    var stall = stallLoad(ex(), pri);
    var su = suggestLoad(ex(), last, prior);
    renderPrev(su);
    /* B6-07: while swapped, hide the original's nudge (Prev still shown). */
    if (curSt().swapAlt) { line.hidden = true; applyBtn.hidden = true; return; }
    if (!su.last) { line.hidden = true; applyBtn.hidden = true; return; }
    /* B6-09: a deload-week suggestion is 10% lighter (and says why). */
    if (deloadActive(payload)) {
      var dp = planFor(ex(), pri);
      if (dp && typeof dp.load === "number" && (dp.load > 0 || ex().assist)) {
        var dl = deloadLoad(ex(), dp.load);
        /* ND-2: fmtDate is regex-derived, the rest sanitize-bounded numbers */
        var dwhen = fmtDate(su.last.date) || DAY_LABEL[cur] || "";
        var dbase = "Last " + esc(dwhen) + ": " + loadNumSr(su.last.load, ex()) + " × " + esc(su.last.reps) + " @" + esc(su.last.rir) + " RIR";
        txt.innerHTML = "Deload week → " + dbase + " · try <b>" + loadNumSr(dl, ex()) + "</b>";
        applyBtn.hidden = false;
        applyBtn.setAttribute("data-load", String(dl));
        line.hidden = false;
        return;
      }
    }
    var when = fmtDate(su.last.date) || DAY_LABEL[cur] || "";
    var base = "Last " + esc(when) + ": " + loadNumSr(su.last.load, ex()) + " × " + esc(su.last.reps) + " @" + esc(su.last.rir) + " RIR";
    if (stall) {
      /* a plateau — double progression can't help, so recommend the stall reset */
      txt.innerHTML = base + " · 3 sessions stalled → reset to <b>" + loadNumSr(stall.load, ex()) + "</b>";
      applyBtn.hidden = false;
      applyBtn.setAttribute("data-load", String(stall.load));
    } else if (su.qualified === 2 && su.suggest !== su.last.load) {
      txt.innerHTML = base + " (hit top twice) → try <b>" + loadNumSr(su.suggest, ex()) + "</b>";
      applyBtn.hidden = false;
      applyBtn.setAttribute("data-load", String(su.suggest));
    } else if (su.qualified === 1 && qualifies(ex(), last)) {
      /* latest session cleared the bar, but it takes two in a row */
      txt.innerHTML = base + " → keep " + loadNumSr(su.last.load, ex()) + " · one more top session to go up";
      applyBtn.hidden = true;
    } else {
      txt.innerHTML = base + " → keep " + loadNumSr(su.last.load, ex());
      applyBtn.hidden = true;
    }
    line.hidden = false;
  }
  function renderSpark() {
    /* filter first, window second: swaps/deloads must not eat the trend window. */
    var entries = Gym.series(payload, cur, idx).filter(progressionEntry).slice(-12); // the original lift's trend
    var wrap = document.getElementById("sparkWrap"), svg = document.getElementById("sparkline");
    var toggle = document.getElementById("trendToggle");
    var has = entries.length >= 2;
    if (toggle) { toggle.hidden = !has; toggle.setAttribute("aria-pressed", appEl.classList.contains("show-trend")?"true":"false"); }
    if (!has) { wrap.hidden = true; return; }
    var vals = entries.map(function (h) {
      var top = topSetOf(ex(), Stats.entrySets(h), h);
      if (!top) return metricForEntry(ex(), h, h.load || 0, h.reps || 0);
      return metricForEntry(ex(), h, top.load || 0, top.reps || 0);
    });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), span = (max - min) || 1;
    var W = 120, H = 28, pad = 2, n = vals.length, d = "";
    for (var i = 0; i < n; i++) {
      var x = n === 1 ? 0 : (i / (n - 1)) * W;
      var y = H - pad - ((vals[i] - min) / span) * (H - 2 * pad);
      d += (i ? " L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    svg.innerHTML = '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    wrap.hidden = !appEl.classList.contains("show-trend");
  }
  /* N15/N26: assisted number is HELP, shown negative ("-45"); 0 = BW. */
  function assistLabel(load) { return load > 0 ? "-" + load : "BW"; }
  function assistWord(load) { return load > 0 ? "help " + load + " lb" : "bodyweight"; }
  /* ND-2: sr-only suffix after assist numbers (" lb help" / " bodyweight") */
  function assistSr(load) { return '<span class="sr-only">' + (load > 0 ? " lb help" : " bodyweight") + "</span>"; }
  function loadNumSr(load, e) { return esc(loadNum(load, e)) + (e && e.assist ? assistSr(load) : ""); }
  /* ND-2: only #loadVal writer; assist mids labelled. */
  function loadMid(e, s, wl) {
    var el = document.getElementById("loadVal");
    el.textContent = s.swapAlt ? swLoadLabel(wl)
      : e.assist ? (s.load > 0 ? "-" + s.load : "0")
      : ((e.load === null && s.load === 0) ? "—" : s.load);
    var mid = /** @type {HTMLElement} */ (el.parentNode);
    if (!s.swapAlt && e.assist) mid.setAttribute("aria-label", "Load (lb) " + el.textContent + ", " + assistWord(s.load));
    else mid.removeAttribute("aria-label");
  }
  /* bare number for prose: assisted = negative help; others unchanged */
  function loadNum(load, e) { return e && e.assist ? assistLabel(load) : String(load); }
  function loadLabel(load, e) {
    if (e.assist) return assistLabel(load);
    if (e.load === null) return load > 0 ? String(load) : "light";
    if (e.load === 0) return load > 0 ? "BW+" + load : "BW";
    return load > 0 ? String(load) : "—";
  }
  /* weight-only display (header, rest prep): always names the imperial unit */
  function loadText(load, e) {
    var t = loadLabel(load, e);
    return (t === "light" || t === "BW" || t === "—") ? t : t + " lb";
  }
  /* B6-07: swapped load is the alternate's plain added weight (BACKLOG). */
  function workingLoad(s) { return s.swapAlt ? (typeof s.swapLoad === "number" ? s.swapLoad : 0) : s.load; }
  /* swapped sets: real external weight (bw:false, assist:false). */
  function liftValuation(e, s) {
    return (s && s.swapAlt) ? { bw: false, assist: false } : { bw: !!e.bw, assist: !!e.assist };
  }
  /* N14: swapLoads remembers each alternate's load (BACKLOG N14). */
  function stashSwapLoad(s) {
    if (!s.swapAlt || typeof s.swapLoad !== "number") return;
    if (!s.swapLoads || typeof s.swapLoads !== "object") s.swapLoads = {};
    s.swapLoads[s.swapAlt] = s.swapLoad;
  }
  function setWorkingLoad(s, v) { if (s.swapAlt) { s.swapLoad = v; stashSwapLoad(s); } else s.load = v; }
  function swLoadLabel(load) { return load > 0 ? String(load) : "light"; }
  function swLoadText(load) { return load > 0 ? load + " lb" : "light"; }
  /* set log: a row per set, done checked, next highlighted; scrolls if long. */
  function renderSetLog(e, s) {
    var rows = Math.max(effSets(e), s.done);
    var html = "";
    for (var i = 0; i < rows; i++) {
      var done = i < s.done;
      var rec = (done && s.sets && s.sets[i]) ? s.sets[i] : { load: workingLoad(s), reps: s.reps, rir: s.rir };
      var cls = "setrow" + (done ? " done" : (i === s.done ? " now" : ""))
        + (i === editSet ? " editing" : "");
      var mark = done ? "✓" : (i === s.done ? "●" : "");
      /* ND-2 (v408): assist rows carry the help-word label. */
      var rowLabel = done && !s.swapAlt && e.assist
        ? ' aria-label="' + esc(assistLabel(rec.load) + " × " + rec.reps + ", " + assistWord(rec.load) + ", at " + rec.rir + " RIR").replace(/"/g, "&quot;") + '"' : "";
      html += '<div class="' + cls + '"' + (done ? ' data-set="' + i + '" role="button" tabindex="0"' + rowLabel : "") + '>'
        + '<span class="sn">' + (i + 1) + '</span>'
        + '<span class="sr">' + (s.swapAlt ? swLoadLabel(rec.load) : loadLabel(rec.load, e)) + " × " + rec.reps + '</span>'
        + '<span class="srir">@' + rec.rir + ' RIR</span>'
        + '<span class="smark" aria-hidden="true">' + mark + '</span>'
        + '</div>';
    }
    document.getElementById("setLog").innerHTML = html;
    var complete = s.done >= effSets(e);
    document.getElementById("setCount").textContent = editSet >= 0
      ? "Editing set " + (editSet + 1) + " — tap Done"
      : complete ? "All " + effSets(e) + " sets done" + (s.done > effSets(e) ? " · " + (s.done - effSets(e)) + " extra" : "")
        : "Set " + (s.done + 1) + " of " + effSets(e);
  }
  /* B5-20: hold 70 ms; patch in place, render on release. */
  function updateLiftReadouts() {
    var e = ex(), s = curSt();
    var wl = workingLoad(s);
    loadMid(e, s, wl);
    document.getElementById("repVal").textContent = s.reps;
    var rirTxt = lastRirTxt(e, s);
    var effRest = restDuration(e.rest, s.rir);
    var loadBig = s.swapAlt
      ? (wl > 0 ? "Load <b>" + wl + "</b> lb" : "start light")
      : e.assist
        ? (s.load > 0 ? "help <b>" + s.load + "</b> lb" : "bodyweight")
        : (e.load === null
          ? (s.load > 0 ? "Load <b>" + s.load + "</b> lb" + (s.guess ? " · starting guess" : "") : "start light")
          : (e.load === 0 ? "bodyweight" : "Load <b>" + s.load + "</b> lb"));
    document.getElementById("exPres").innerHTML =
      "<b>" + s.reps + (e.top > s.reps ? "–" + e.top : "") + "</b> reps · " + loadBig
      + " · " + rirTxt + " · Rest " + fmt(effRest);
    var row = editSet >= 0 ? document.querySelector(".setrow.editing") : document.querySelector(".setrow.now");
    if (row) {
      row.querySelector(".sr").textContent = (s.swapAlt ? swLoadLabel(wl) : loadLabel(s.load, e)) + " × " + s.reps;
      row.querySelector(".srir").textContent = "@" + s.rir + " RIR";
      /* ND-2: the editing row's name tracks its visible text */
      if (!s.swapAlt && e.assist) row.setAttribute("aria-label", assistLabel(s.load) + " × " + s.reps + ", " + assistWord(s.load) + ", at " + s.rir + " RIR");
    }
    paintRamp(e, s, wl, !!s.swapAlt);
  }
  function paintRamp(e, s, wl, sw) {
    var el = document.getElementById("rampLine");
    if (!el) return;
    var r = editSet < 0 && s.done === 0 && !s.guess ? Gym.rampFor(e, sw ? wl : (s.load > 0 ? s.load : e.load), idx === 0) : null;
    el.hidden = !r;
    if (r) el.textContent = rampText(r);
  }
  function renderLift() {
    syncRestQuiet();
    var e = ex(), s = curSt(), list = DAYS[cur].ex;
    var nxIdx = Rest.nextLift(idx, list.length, firstOpen(idx + 1), firstOpen(0));
    var sw = !!s.swapAlt, wl = workingLoad(s), setsLogged = (s.sets || []).length > 0;
    var anyDone = false;
    list.forEach(function (x, i) { if (st(cur, i).done > 0) anyDone = true; });
    document.getElementById("liftMeta").textContent = (DAY_LABEL[cur] || "") + " · Lift " + (idx + 1) + " of " + list.length + " · ~" + (anyDone ? dayMinsLeft(cur, payload.state, calOpts()) : dayMins(cur, calOpts())) + " min" + (anyDone ? " left" : "");
    document.getElementById("exName").textContent = sw ? s.swapAlt : e.n;
    /* the swap's one-line state: what it replaced, or why it is locked */
    var swapSub = document.getElementById("swapSub");
    if (swapSub) {
      swapSub.hidden = !(sw || setsLogged);
      swapSub.textContent = setsLogged ? "Swap locked — sets logged" : "Swapped for " + e.n;
    }
    var swapBtn = document.getElementById("swapBtn");
    if (swapBtn) {
      swapBtn.disabled = setsLogged;
      swapBtn.textContent = sw ? "Using " + s.swapAlt + " — undo" : "Swap";
      if (!sw && !setsLogged) swapBtn.setAttribute("aria-expanded", swapOpen ? "true" : "false");
      else swapBtn.removeAttribute("aria-expanded");
    }
    /* N14: alternatives chooser */
    var scEl = document.getElementById("swapChoices");
    if (scEl) {
      var showChoices = swapOpen && !sw && !setsLogged;
      if (!showChoices && scEl.contains(document.activeElement)) swapBtn.focus();
      scEl.hidden = !showChoices;
      if (showChoices) {
        scEl.innerHTML = "";
        (e.alts || []).forEach(function (name) {
          var b = document.createElement("button");
          b.type = "button"; b.className = "swapchoice"; b.textContent = name;
          b.onclick = function () { chooseSwap(name); };
          scEl.appendChild(b);
        });
        var cx = document.createElement("button");
        cx.type = "button"; cx.className = "swapchoice cancel"; cx.textContent = "Cancel";
        cx.onclick = function () { swapOpen = false; render(); };
        scEl.appendChild(cx);
      }
    }

    /* N8: seed a starting guess; s.guess marks it until set 1. */
    if (!sw && e.load === null && s.load === 0 && !setsLogged && !s.guess && Gym.LOAD_GUESS_FROM[e.id]) {
      var gLoad = Gym.guessLoad(e, loadForId(Gym.LOAD_GUESS_FROM[e.id]));
      if (gLoad) { s.load = gLoad; s.guess = 1; commit(); }
    }

    var rirTxt = lastRirTxt(e, s);
    var loadBig = sw
      ? (wl > 0 ? "Load <b>" + wl + "</b> lb" : "start light")
      : e.assist
        ? (s.load > 0 ? "help <b>" + s.load + "</b> lb" : "bodyweight")
        : (e.load === null
          ? (s.load > 0 ? "Load <b>" + s.load + "</b> lb" + (s.guess && !setsLogged ? " · starting guess" : "") : "start light")
          : (e.load === 0 ? "bodyweight" : "Load <b>" + s.load + "</b> lb"));
    var effRest = restDuration(e.rest, s.rir);
    document.getElementById("exPres").innerHTML =
      "<b>" + s.reps + (e.top > s.reps ? "–" + e.top : "") + "</b> reps · " + loadBig
      + " · " + rirTxt + " · Rest " + fmt(effRest);
    document.getElementById("exCue").textContent = e.cue;
    /* the cue describes the original movement — hide it while swapped (B6-07) */
    document.getElementById("exCue").style.display = sw ? "none" : "";
    document.getElementById("tempoLine").style.display = ""; // the cue is the same for every lift

    /* N2: per-side lifts say both sides are one set, then the full rest. */
    var perLine = document.getElementById("perLine");
    if (perLine) {
      var perSide = !sw && e.per === "side";
      perLine.hidden = !perSide;
      if (perSide) perLine.textContent = "Both sides = 1 set · then rest " + fmt(effRest);
    }
    /* N4: near last set, name the next lift the app will go to. */
    var nextLine = document.getElementById("nextLine");
    if (nextLine) {
      var showNext = editSet < 0 && s.done >= effSets(e) - 1;
      nextLine.hidden = !showNext;
      if (showNext) {
        if (nxIdx < 0) {
          nextLine.textContent = "Last lift of the day";
        } else {
          var ne = list[nxIdx], ns = st(cur, nxIdx);
          var nName = ns.swapAlt ? ns.swapAlt : ne.n;
          var nLoadTxt = "";
          /* N26: assisted next lift reports actual help; 0 help = bodyweight. */
          if (!ns.swapAlt && ne.assist) nLoadTxt = ns.load > 0 ? "help " + ns.load : "bodyweight";
          else if (!ns.swapAlt && ne.load === 0) nLoadTxt = "bodyweight";
          else {
            var nLoad = ns.swapAlt ? workingLoad(ns) : (ns.load > 0 ? ns.load : ne.load);
            if (nLoad != null && nLoad > 0) nLoadTxt = String(nLoad);
            else nLoadTxt = "start light";
          }
          nextLine.innerHTML = "Next: <b>" + esc(nName) + "</b>" + (nLoadTxt ? " · " + esc(nLoadTxt) : "");
        }
      }
    }
    /* N7: ramp is display-only, before set 1. */
    paintRamp(e, s, wl, sw);

    var complete = s.done >= effSets(e);
    renderSetLog(e, s);

    loadMid(e, s, wl);
    document.getElementById("repVal").textContent = s.reps;
    rirRow.querySelectorAll(".rir").forEach(function (b) {
      var on = s.rir === parseInt(b.getAttribute("data-rir"), 10);
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false"); // the fill is invisible to a screen reader
    });
    rirHint.textContent = rirText(s.rir); // N13: the selected RIR, in plain words

    var btn = document.getElementById("doneBtn");
    btn.classList.toggle("complete", complete);
    btn.textContent = editSet >= 0 ? "Done editing" : complete ? "✓ Add extra set" : "Set Done";
    btn.removeAttribute("aria-pressed");
    btn.setAttribute("aria-label", editSet >= 0 ? "Done editing — finish editing this set" : complete ? "Add extra set — all sets done" : "Set Done");

    /* N5: finished lift's primary action moves on (B3-34 target). */
    var goBtn = document.getElementById("goNextBtn");
    if (goBtn) {
      var openIdx = complete && editSet < 0 ? nxIdx : -1;
      var showGo = complete && editSet < 0;
      goBtn.hidden = !showGo;
      if (showGo) {
        if (openIdx >= 0) {
          var oe = list[openIdx], os = st(cur, openIdx);
          var oName = os.swapAlt ? os.swapAlt : oe.n;
          goBtn.textContent = "Next: " + oName + " →";
          goBtn.setAttribute("aria-label", "Next: " + oName + " — go to the next unfinished lift");
          goBtn.onclick = function () { openLift(openIdx); };
        } else {
          goBtn.textContent = "All lifts done ✓";
          goBtn.setAttribute("aria-label", "All lifts done — back to the day view");
          goBtn.onclick = function () { showDay(); };
        }
      }
    }

    var hint = document.getElementById("hint");
    if (hint.textContent !== hintText) hint.textContent = hintText;
    hint.className = "hint" + (hintText ? " show" : "") + (hintGood ? " good" : "");

    setNavDisabled();
    renderSuggest();
    renderSpark();
  }
  /* -- progress view -- */
  function renderProgress() {
    var todayKey = Gym.dateKey();
    var snap = Stats.progressSnapshot(payload, DAYS, progressMetric, todayKey, DAY_LIFTS, DAY_KEYS);
    document.getElementById("pSessions").textContent = snap.workouts;
    document.getElementById("pSets").textContent = snap.sets;
    document.getElementById("pDays").textContent = snap.weekDone + "/" + snap.weekTotal;
    document.getElementById("pSub").textContent = snap.workouts
      ? snap.workouts + " " + pl(snap.workouts, "workout") + " · " + Stats.compactVol(snap.volume) + " lb · "
        + snap.weekDone + "/" + snap.weekTotal + " this week"
      : "No workouts yet — open a lift to begin";

    var byDay = snap.byDay;
    var max = 1;
    DAY_KEYS.forEach(function (d) { if (byDay[d] > max) max = byDay[d]; });
    var labels = { fri: "Friday", sat: "Saturday", sun: "Sunday", mon: "Monday" };
    var bars = "";
    DAY_KEYS.forEach(function (d) {
      var v = byDay[d], pct = Math.round((v / max) * 100);
      bars += '<div class="pdayrow"><span class="pdname">' + labels[d] + '</span>'
        + '<span class="pdbar' + (v ? "" : " zero") + '"><i style="width:' + pct + '%"></i></span>'
        + '<span class="pdval">' + (v ? Stats.compactVol(v) + " lb" : "—") + '</span></div>';
    });
    document.getElementById("pDayBars").innerHTML = bars;

    document.getElementById("heatmap").innerHTML = snap.weeks.map(function (w) {
      return '<span class="hweek">' + DAY_KEYS.map(function (d) {
        return '<i class="hday' + (w[d] ? " on" : "") + '"></i>';
      }).join("") + "</span>";
    }).join("");
    document.getElementById("pHeatCount").textContent = snap.heatCount + "/" + snap.heatTotal;
    document.getElementById("pHeatTitle").textContent = "Training days · " + snap.heatWeeks + " weeks"; // via snapshot
    var heatSum = document.getElementById("heatSummary");
    if (heatSum) heatSum.textContent = snap.heatCount + " of " + snap.heatTotal + " training days in the last " + snap.heatWeeks + " weeks";

    var recent = snap.recent, svg = document.getElementById("pSpark");
    if (recent.length < 2) { svg.innerHTML = ""; }
    else {
      var vals = recent.map(function (r) { return r.volume; });
      var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), span = (mx - mn) || 1;
      var W = 280, H = 64, pad = 4, n = vals.length, path = "";
      for (var i = 0; i < n; i++) {
        var x = (i / (n - 1)) * W;
        var y = H - pad - ((vals[i] - mn) / span) * (H - 2 * pad);
        path += (i ? " L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
      }
      svg.innerHTML = '<path d="' + path + '" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    var wow = snap.wow;
    var wowTxt = "";
    if (recent.length) {
      if (wow.hasPrev) {
        wowTxt = " · " + (wow.deltaPct >= 0 ? "▲" : "▼") + Math.abs(wow.deltaPct) + "% vs prior 7d";
      } else if (recent.length > 1) {
        wowTxt = " · tonnage trend"; // no trend line is drawn from a single session
      }
    }
    document.getElementById("pNote").textContent = recent.length
      ? "Last " + recent.length + " " + pl(recent.length, "session") + wowTxt
      : "Log a full lift to see the trend";

    var pr = snap.pr;
    /* v202: a plain load-less lift's PR metric is a rep count, not a 1RM. */
    var prTxt = !pr ? "" : "PR " + pr.name + " · " + (pr.bw || pr.assist || pr.load > 0
      ? Math.round(pr.metric) + " lb" : pr.reps + " " + pl(pr.reps, "rep"));
    document.getElementById("pPr").textContent = prTxt;

    var movers = snap.movers;
    document.getElementById("pMovers").innerHTML = movers.length
      ? movers.map(function (m) {
          var sign = m.pct > 0 ? "+" : "";
          return '<li class="pmover"><span class="pmname">' + esc(m.name) + '</span>'
            + '<span class="pmdelta ' + (m.pct >= 0 ? "up" : "down") + '">' + sign + m.pct + '%</span></li>';
        }).join("")
      : '<li class="pmover empty">No comparable lifts yet</li>';
  }

  /* undo/restart enable only when the visible lift has sets */
  function syncUndo() {
    var done = (view === "lift" || appEl.classList.contains("resting")) ? curSt().done : 0;
    undoSetBtn.disabled = done === 0;
    resetLiftBtn.disabled = done === 0;
    appEl.classList.toggle("can-undo", done > 0);
  }
  function render() {
    appEl.classList.toggle("lift-mode", view === "lift");
    applyVisibility();
    if (view === "day") renderDay();
    else if (view === "progress") renderProgress();
    else renderLift();
    syncUndo();
    if (appEl.classList.contains("resting")) renderRestView(restCtl.view());
  }

  /* ── rest timer (timestamp-based: honest if the phone sleeps) ── */
  /* restctl orchestrates; shell paints. */
  var rInt = null, rArmT = null, restPrepIdx = -1, lastRestPhase = "idle";

  function resetPauseUi() { timerBar.classList.remove("paused"); pauseBtn.textContent = "Pause"; }
  function stopInterval() { if (rInt) { clearInterval(rInt); rInt = null; } }
  function startInterval() { stopInterval(); rInt = setInterval(tickRest, 200); }
  /* only an active, unfrozen rest ticks; the finish arm freezes it */
  function syncRestInterval(v) {
    if (v.ticking) { if (!rInt) startInterval(); }
    else stopInterval();
  }
  var restCtl = Gym.createRestController({
    Machine: Machine, Rest: Rest,
    now: function () { return Date.now(); },
    cur: function () { return cur; },
    idx: function () { return idx; },
    dayLen: function () { return DAYS[cur].ex.length; },
    done: function () { return curSt().done; },
    sets: function () { return effSets(ex()); },
    exRest: function () { return ex().rest; },
    editSet: function () { return editSet; },
    firstOpen: function (from) { return firstOpen(from); },
    elapsed: function () { return Gym.sessionElapsedSec(payload); },
    prep: function (tIdx) {
      var e = DAYS[cur].ex[tIdx], s = st(cur, tIdx);
      var wl = workingLoad(s);
      return {
        name: tIdx === idx ? "Set " + (s.done + 1) + " of " + effSets(e)
                           : "Next — " + (s.swapAlt ? s.swapAlt : e.n) + ", Set " + (s.done + 1) + " of " + effSets(e),
        load: s.swapAlt ? swLoadText(wl) : (e.assist ? assistLabel(wl) : loadText(wl, e)), reps: String(s.reps)
      };
    }
  });
  function apply(out) {
    /* v416: schedule (never sync) at apply-end — past the caller's stack. */
    var fx = out.effects, i, e;
    for (i = 0; i < fx.length; i++) {
      e = fx[i];
      if (e.type === "beep") beepGo();
      else if (e.type === "vibrate") { if (navigator.vibrate) navigator.vibrate(e.ms); }
      else if (e.type === "notify") notifyRestDone("done");
      else if (e.type === "notifyPrep") notifyRestDone("prep");
      else if (e.type === "pushSchedule" || e.type === "pushCancel") applyPushEffect(e);
      else if (e.type === "advanceTo") { resetEdit(); idx = e.idx; }
      else if (e.type === "finishWorkout") { clearUndo(); finishWorkout(); }
      else if (e.type === "commit") commit();
      else if (e.type === "render") render();
      else if (e.type === "scheduleFinishReset") {
        if (rArmT) clearTimeout(rArmT);
        rArmT = setTimeout(function () {
          renderRestView(restCtl.finishReset().view);
        }, e.ms);
      }
      else if (e.type === "closeDetails") setRestDetails(false);
      else if (e.type === "blurIfOutside") { if (document.activeElement && !timerBar.contains(document.activeElement)) document.activeElement.blur(); }
    }
    if (out.view.phase !== lastRestPhase) {
      lastRestPhase = out.view.phase;
      /* every transition except into GO makes the previous banner stale */
      if (out.view.phase !== "go") clearRestNotifications();
    }
    renderRestView(out.view);
    scheduleDischarge();
    if (out.focusLift) {
      var ft;
      if (editSet>=0){ft=document.getElementById("doneBtn");if(!ft||!ft.getClientRects().length)ft=document.querySelector('.setrow[data-set="'+editSet+'"]');}
      if(!ft) ft=view==="lift"?document.getElementById("exName"):liftList.querySelector('.liftrow[data-i="'+idx+'"]')||liftList.querySelector(".liftrow");
      if(ft&&ft.getClientRects().length) ft.focus();
    }
  }
  function syncRestQuiet() {
    var v = restCtl.view();
    appEl.classList.toggle("rest-quiet", (v.phase === "active" || v.phase === "paused") && editSet < 0);
  }
  function renderRestView(v) {
    syncRestInterval(v);
    syncRestQuiet();
    if (v.phase === "active" && v.secs > 0) restEndEst = Date.now() + v.secs * 1000; // N9 anchor
    if (v.phase === "idle") {
      if (timerBar.contains(document.activeElement)) document.activeElement.blur();
      timerBar.classList.remove("active", "go");
      appEl.classList.remove("resting");
      setRestDetails(false);
      resetPauseUi();
      skipBtn.textContent = "End rest";
      restClock.textContent = "Rest";
      restClock.removeAttribute("aria-label");
      restLive.setAttribute("aria-live", "polite");
      restBarFill.style.width = "0";
      restNext.textContent = "";
      setRestElapsed(null);
      setRestLabel(v.label || "", v.msg || "Starts after Set Done");
      renderRestPrep(v);
      applyVisibility();
      return;
    }
    if (v.phase === "go") {
      timerBar.classList.remove("paused");
      timerBar.classList.add("go");
      resetPauseUi();
      restLive.setAttribute("aria-live", "assertive");
      restClock.textContent = "GO";
      restClock.setAttribute("aria-label", "Rest complete — GO");
      restBarFill.style.width = "100%";
      restNext.textContent = v.nextText;
      setRestElapsed(v.elapsedSec);
      skipBtn.textContent = v.skipLabel;
      setRestLabel("GO", v.msg);
      renderRestPrep(v);
      return;
    }
    timerBar.classList.add("active");
    timerBar.classList.remove("go");
    appEl.classList.add("resting");
    restLive.setAttribute("aria-live", "polite");
    if (v.phase === "paused") { timerBar.classList.add("paused"); pauseBtn.textContent = "Resume"; }
    else { timerBar.classList.remove("paused"); pauseBtn.textContent = "Pause"; }
    restClock.textContent = fmt(v.secs);
    restClock.setAttribute("aria-label", v.phase === "paused" ? "Rest paused — " + fmt(v.secs) + " remaining" : "Rest time remaining");
    // v349: fractional width feeds the .25s CSS transition fine steps.
    restBarFill.style.width = (v.progress * 100).toFixed(2) + "%";
    restNext.textContent = v.nextText;
    setRestElapsed(v.elapsedSec);
    skipBtn.textContent = v.skipLabel;
    setRestLabel(v.label, v.msg);
    renderRestPrep(v);
    applyVisibility();
  }
  /* B3-16: workout elapsed on the rest screen */
  function setRestElapsed(sec) {
    if (sec === null || sec === undefined) {
      restElapsedEl.hidden = true;
      restElapsedEl.textContent = "";
      return;
    }
    restElapsedEl.textContent = "Workout " + fmt(sec);
    restElapsedEl.hidden = false; // CSS hides it during peek in every phase
  }
  function setRestLabel(t, m) {
    var a = document.getElementById("restLabel"), b = document.getElementById("restMsg");
    if (a.textContent !== t) a.textContent = t;
    if (b.textContent !== m) b.textContent = m;
  }
  function setRestDetails(open) {
    var fe=!open&&editSet>=0&&appEl.classList.contains("resting");
    if(fe) finishEdit();
    appEl.classList.toggle("show-details",!!open);
    detailsBtn.textContent=detailsBtn.getAttribute(open?"data-hide":"data-show");
    detailsBtn.setAttribute("aria-expanded",open?"true":"false");
    applyVisibility(); if(fe) detailsBtn.focus();
  }
  detailsBtn.onclick = function () { setRestDetails(!appEl.classList.contains("show-details")); };

  function tickRest() { apply(restCtl.tick(Date.now())); }
  function timerIdle(label, msg) { apply(restCtl.idle(label, msg)); }

  var actx = null;
  function ensureAudio() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
    } catch (e) {}
  }
  function beepGo() {
    if (!actx) return;
    try {
      var t = actx.currentTime;
      [0, 0.22].forEach(function (off) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine"; o.frequency.value = 880;
        o.connect(g); g.connect(actx.destination);
        g.gain.setValueAtTime(0.0001, t + off);
        g.gain.exponentialRampToValueAtTime(0.22, t + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.16);
        o.start(t + off); o.stop(t + off + 0.18);
      });
    } catch (e) {}
  }
  function renderRestPrep(v) {
    var prep = document.getElementById("restPrep");
    if (!prep) return;
    var dayOk = !appEl.classList.contains("resting") || !payload.active || payload.active.day === cur;
    prep.hidden = !v.showPrep || !dayOk;
    if (prep.hidden) {
      if (prep.contains(document.activeElement)||document.activeElement===restClock||document.activeElement===pauseBtn) { var go = document.getElementById("skipRest"); if (go && go.getClientRects().length) go.focus(); }
      restPrepIdx = -1; return;
    }
    restPrepIdx = v.prepIdx;
    document.getElementById("restPrepName").textContent = v.prepName;
    /* ND-2 (B.6, v408): assist prep paints help-word suffix (bounded). */
    (function () {
      var pl = document.getElementById("restPrepLoad");
      var pv = v.prepIdx >= 0 ? st(cur, v.prepIdx) : null, pe = v.prepIdx >= 0 ? DAYS[cur].ex[v.prepIdx] : null;
      if (pv && pe && !pv.swapAlt && pe.assist) pl.innerHTML = esc(v.prepLoad) + assistSr(v.prepLoad === "BW" ? 0 : workingLoad(pv));
      else pl.textContent = v.prepLoad;
    })();
    document.getElementById("restPrepReps").textContent = v.prepReps;
    var rampEl = document.getElementById("restPrepRamp");
    if (rampEl) {
      var tIdx = v.prepIdx, rRamp = null;
      if (tIdx >= 0) {
        var te = DAYS[cur].ex[tIdx], ts = st(cur, tIdx);
        if (ts.done === 0 && !ts.guess) {
          rRamp = Gym.rampFor(te, ts.swapAlt ? workingLoad(ts) : (ts.load > 0 ? ts.load : te.load), tIdx === 0);
        }
      }
      rampEl.hidden = !rRamp;
      if (rRamp) rampEl.textContent = rampText(rRamp);
    }
  }
  document.getElementById("plus15").onclick = function () { apply(restCtl.extend15()); };
  pauseBtn.onclick = function () {
    var ph = restCtl.view().phase;
    if (ph === "paused") apply(restCtl.resume());
    else if (ph === "active") apply(restCtl.pause());
  };
  /* at GO the timer surface is the advance button */
  timerBar.addEventListener("click", function (ev) {
    if (!timerBar.classList.contains("go")) return;
    if (ev.target.closest("button")) return;
    apply(restCtl.skip(true));
  });
  function clearUndo() { appEl.classList.remove("can-undo"); }
  skipBtn.onclick = function () { apply(restCtl.skip(false)); };
  /* undo acts on viewed lift */
  function undoSet() {
    resetEdit();
    var s = curSt();
    if (s.done <= 0) return;
    var arr = payload.liftHistory && payload.liftHistory[cur + ":" + idx];
    var banked = Gym.bankedSnapshot(arr, s, payload);
    s.done--;
    if (s.sets && s.sets.length > s.done) s.sets.length = s.done;
    if (s.done <= 0) { s.topHits = 0; s.lastRir = null; }
    if (s.done < effSets(ex())) {
      if (banked && arr && arr.length) arr.pop();
    } else bankLift(cur, idx);
    /* refresh the finished session's derived set snapshot */
    if (payload.active && payload.active.status === "complete") Gym.finalizeSession(payload);
    stopInterval();
    timerIdle("", "Set removed — back to set " + (s.done + 1) + ".");
    commit(); render();
    var ae=document.activeElement;
    if(!ae||ae===document.body||ae.disabled||!ae.getClientRects().length){var ft=view==="lift"?document.getElementById("doneBtn"):liftList.querySelector(".liftrow.now")||liftList.querySelector(".liftrow"); if(ft&&ft.getClientRects().length) ft.focus();}
  }
  undoBtn.onclick = undoSet;
  undoSetBtn.onclick = undoSet;

  /* -- session timer — from the persisted active session clock -- */
  var sInt = null;
  function sessionSecs() { return Gym.sessionElapsedSec(payload); }
  function tickSession() {
    var secs = sessionSecs();
    var el = document.getElementById("elapsed");
    if (el) el.textContent = fmt(secs);
    sessBtn.classList.toggle("has-time", secs > 0);
  }
  function renderSessionPill() {
    var secs = sessionSecs();
    var done = payload.active && payload.active.status === "complete";
    var t = fmt(done ? 0 : secs);
    if (sInt) {
      sessBtn.classList.add("on");
      sessBtn.innerHTML = "⏸ <span id='elapsed'>" + t + "</span>";
    } else {
      /* "Start" only when nothing has elapsed yet; paused means Resume. */
      sessBtn.classList.remove("on");
      sessBtn.innerHTML = "▶ <span class='startlbl'>" + (!done && secs > 0 ? "Resume" : "Start") + "</span><span id='elapsed'>" + t + "</span>";
    }
    sessBtn.classList.toggle("has-time", secs > 0 && !done);
    sessBtn.setAttribute("aria-label", sInt ? "Pause workout timer" : (!done && secs > 0 ? "Resume workout timer" : "Start workout timer"));
  }
  function syncClock(){var run=!!(payload.active&&payload.active.runningSince);if(run&&!sInt){sInt=setInterval(tickSession,500);keepAwake();}if(!run&&sInt){clearInterval(sInt);sInt=null;if(!appEl.classList.contains("resting"))releaseAwake();}renderSessionPill();}
  function startSessionTimer() {
    if (sInt) return;
    if (payload.active && payload.active.status === "complete") payload.active = Gym.emptySession(DAYS[cur] ? cur : Gym.todayDay(splitMode()));
    Gym.startSessionClock(payload);
    sInt = setInterval(tickSession, 500);
    renderSessionPill();
    keepAwake();
    commit();
  }
  function pauseSession() {
    tickSession();
    clearInterval(sInt); sInt = null;
    Gym.pauseSessionClock(payload);
    releaseAwake();
    renderSessionPill();
    commit();
  }
  /* Finished-day Start wipes live done/sets: two-tap first (B3-22). */
  function startFresh() {
    resetEdit(); planMsg = ""; timerIdle("", "");
    Gym.startSession(payload, DAYS[cur] ? cur : Gym.todayDay(splitMode())); render();
    if (payload.active.day !== cur) switchDay(payload.active.day);
    startSessionTimer();
  }
  sessBtn.onclick = function () {
    if (sInt) { pauseSession(); return; }
    if (payload.active && payload.active.status === "complete") { twoTap(sessBtn, "▶ Tap again?", startFresh); return; }
    if (payload.active && payload.active.day && payload.active.day !== cur) switchDay(payload.active.day);
    startSessionTimer();
  };

  /* -- wake lock — best effort, silent if unavailable -- */
  var wakeLock = null;
  function keepAwake() {
    if (!("wakeLock" in navigator)) return;
    if (wakeLock && !wakeLock.released) return;
    navigator.wakeLock.request("screen").then(function (w) {
      wakeLock = w;
      w.addEventListener("release", function () { if (wakeLock === w) wakeLock = null; });
    }).catch(function () {});
  }
  function releaseAwake() {
    if (!wakeLock) return;
    var w = wakeLock; wakeLock = null;
    try { var p = w.release(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }
    /* throttle SW update checks on return */
  var swCheckAt = 0;
  function checkForDeploy() {
    if (!swReg || typeof swReg.update !== "function") return;
    if (Date.now() - swCheckAt < 600000) return; // at most once every 10 min
    swCheckAt = Date.now();
    try {
      var p = swReg.update();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") return;
    /* N9: re-acquire the wake lock on return while a session/rest is live */
    if (sInt || appEl.classList.contains("resting")) keepAwake();
    /* N3 v416: clean on return → discharge; else the bar stays up. */
    if (dischargeReload()) return;
    scheduleDischarge();
    if (pendingUpdate) { if (updateBarText) updateBarText.textContent = "App updated — reload to use the new version."; /* v422 T1-2 */ updateBar.hidden = false; }
    checkForDeploy(); initNotify();
  });

  var RIR_TXT = [
    "0 in the tank — couldn't do another rep",
    "1 in the tank — one more rep if you had to",
    "2 in the tank — two more reps if you had to",
    "3 in the tank — three more reps if you had to",
    "4 in the tank — easy, four or more left"
  ];
  function rirText(rir) { return RIR_TXT[Math.max(0, Math.min(4, rir | 0))]; }
  function lastRirTxt(e,s){return e.partial&&s.done===effSets(e)-1&&s.rir<=1?"0–1 RIR · last set":s.rir+" RIR";}
  for (var ri = 0; ri <= 4; ri++) {
    (function (rv) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "rir"; b.textContent = String(rv); b.setAttribute("data-rir", String(rv));
      b.setAttribute("aria-label", rirText(rv));
      b.onclick = function () {
        curSt().rir = rv;
        if (editSet >= 0) applySetEdit();
        commit(); render(); renderRestPrep(restCtl.view());
      };
      rirRow.appendChild(b);
    })(ri);
  }

  /* -- steppers — tap once, press-and-hold repeats -- */
  /** Write the working load/reps/RIR into the set currently being edited. */
  function applySetEdit() {
    var s = curSt(), e = ex();
    if (editSet < 0) return;
    if (!s.sets || !s.sets[editSet]) {
      if (editBackup) { setWorkingLoad(s, editBackup.load); s.reps = editBackup.reps; s.rir = editBackup.rir; }
      editSet = -1; editBackup = null; editSetOrig = null;
      return;
    }
    var prevSet = s.sets[editSet];
    s.sets[editSet] = { load: workingLoad(s), reps: s.reps, rir: s.rir, edited: true };
    if (prevSet && typeof prevSet.t === "number") s.sets[editSet].t = prevSet.t;
    if (s.done >= effSets(e)) bankLift(cur, idx);
  }
  function startEdit(i) {
    if (editSet >= 0) finishEdit(); // commit the active row before switching, so its edit cannot become another set's baseline
    var s = curSt();
    if (!s.sets || !s.sets[i]) return;
    if (editSet !== i) { editBackup = { load: workingLoad(s), reps: s.reps, rir: s.rir }; editSetOrig = JSON.parse(JSON.stringify(s.sets[i])); }
    editSet = i;
    setWorkingLoad(s, s.sets[i].load); s.reps = s.sets[i].reps; s.rir = s.sets[i].rir;
    hintText = ""; hintGood = false; render();
    var db=document.getElementById("doneBtn"); if(db) db.focus();
  }
  function finishEdit() {
    var s = curSt();
    if (editSet < 0) return;
    var ei = editSet;
    applySetEdit();
    if (editBackup) { setWorkingLoad(s, editBackup.load); s.reps = editBackup.reps; s.rir = editBackup.rir; }
    editSet = -1; editBackup = null; editSetOrig = null;
    hintText = ""; hintGood = false;
    commit(); render();
    var db=document.getElementById("doneBtn");
    var ft=(db&&db.getClientRects().length)?db:document.querySelector('.setrow[data-set="'+ei+'"]');
    if(ft&&ft.focus) ft.focus();
    /* N3 v416: schedule only. */
    scheduleDischarge();
  }
  /* caps (B3-18) */
  var MAX_LOAD = 2000, MAX_REPS = 999;
  function clampLoad(v) { return Math.min(MAX_LOAD, Math.max(0, v)); }
  function clampReps(v) { return Math.min(MAX_REPS, Math.max(1, v)); }
  /* Steppers target any lift: lift view = current, rest prep = its target. */
  function stepLoad(d, tIdx) {
    if (tIdx === undefined || tIdx < 0) tIdx = idx;
    var s = st(cur, tIdx), e = DAYS[cur].ex[tIdx];
    /* the working load field follows the swap mode (B6-07) */
    var wl = workingLoad(s);
    /* N26: assisted shows negative help, so ▲ = LESS help (harder). */
    var dir = (!s.swapAlt && e.assist) ? -d : d;
    setWorkingLoad(s, clampLoad(Math.round((wl + dir * e.step) * 100) / 100));
    if (editSet >= 0) applySetEdit();
    scheduleSave();
    if (view === "lift") updateLiftReadouts();
    renderRestPrep(restCtl.view());
    syncRestNext();
  }
  function stepReps(d, tIdx) {
    if (tIdx === undefined || tIdx < 0) tIdx = idx;
    var s = st(cur, tIdx);
    s.reps = clampReps(s.reps + d);
    if (editSet >= 0) applySetEdit();
    scheduleSave();
    if (view === "lift") updateLiftReadouts();
    renderRestPrep(restCtl.view());
    syncRestNext();
  }
  function syncRestNext() {
    if (!appEl.classList.contains("resting")) return;
    var t = nextUpText();
    restCtl.setNextText(t); restNext.textContent = restCtl.view().nextText;
  }
  function bindStepper(id, fn) {
    var b = document.getElementById(id), delay = null, rep = null, held = false;
    function stop() {
      if (delay) { clearTimeout(delay); delay = null; }
      if (rep) { clearInterval(rep); rep = null; render(); } // full render on hold release (B5-20)
      flushSave();
    }
    b.addEventListener("pointerdown", function () {
      held = false; stop();
      delay = setTimeout(function () { delay = null; fn(); held = true; rep = setInterval(fn, 70); }, 400);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) { b.addEventListener(ev, stop); });
    b.addEventListener("click", function () { if (held) { held = false; return; } fn(); });
  }
  bindStepper("loadDown", function () { stepLoad(-1); });
  bindStepper("loadUp", function () { stepLoad(1); });
  bindStepper("repDown", function () { stepReps(-1); });
  bindStepper("repUp", function () { stepReps(1); });
  bindStepper("restLoadDown", function () { if (restPrepIdx >= 0) stepLoad(-1, restPrepIdx); });
  bindStepper("restLoadUp", function () { if (restPrepIdx >= 0) stepLoad(1, restPrepIdx); });
  bindStepper("restRepDown", function () { if (restPrepIdx >= 0) stepReps(-1, restPrepIdx); });
  bindStepper("restRepUp", function () { if (restPrepIdx >= 0) stepReps(1, restPrepIdx); });

  var editingValue = false;
  function editValue(valueEl, current, step, apply) {
    if (editingValue) return;
    editingValue = true;
    var mid = valueEl.parentNode, prev = document.activeElement;
    var inp = document.createElement("input");
    inp.type = "number"; inp.inputMode = "decimal"; inp.step = String(step);
    /* ND-2 (A.3): assisted non-swapped field shows negative help — name it */
    var assistHint = valueEl.id === "loadVal" && !curSt().swapAlt && ex().assist;
    inp.className = "vin"; inp.value = String(current); inp.setAttribute("aria-label", assistHint ? "Enter load (lb) — amount of help" : valueEl.id === "loadVal" ? "Enter load (lb)" : "Enter reps");
    valueEl.style.display = "none"; mid.appendChild(inp); inp.focus(); inp.select();
    function finish(commit, fromBlur) {
      if (!editingValue) return;
      editingValue = false;
      var v = parseFloat(inp.value), vid = valueEl.id;
      inp.remove(); valueEl.style.display = "";
      if (commit && isFinite(v)) apply(v); else render();
      var lmEl = vid && document.getElementById(vid) ? /** @type {HTMLElement|null} */ (document.getElementById(vid).parentElement) : null;
      var ft = /** @type {HTMLElement|null} */ ((prev && prev instanceof HTMLElement && prev.isConnected && prev.getClientRects().length) ? prev : lmEl);
      if (!fromBlur && ft) try { ft.focus(); } catch(e){}
      /* N3 v416: schedule only. */
      scheduleDischarge();
    }
    inp.onkeydown = function (ev) { if (ev.key==="Enter"||ev.key==="Escape") { ev.preventDefault(); ev.stopPropagation(); finish(ev.key==="Enter"); } };
    inp.onblur = function () { finish(true, 1); };
  }
  function editLoad() {
    var s = curSt(), cur_ex = ex(), wl = workingLoad(s);
    /* the field prefills the same signed number it displays ("-45" of help) */
    var shown = (!s.swapAlt && cur_ex.assist && wl > 0) ? -wl : wl;
    editValue(document.getElementById("loadVal"), shown, cur_ex.step, function (v) {
      /* N26: −45 or 45 typed on assist = 45 help (stored positive). */
      var typed = (!s.swapAlt && cur_ex.assist) ? Math.abs(v) : v;
      setWorkingLoad(s, clampLoad(Gym.round2(typed))); if (editSet >= 0) applySetEdit(); commit(); render(); renderRestPrep(restCtl.view()); syncRestNext();
    });
  }
  function editReps() {
    editValue(document.getElementById("repVal"), curSt().reps, 1, function (v) {
      curSt().reps = clampReps(Math.round(v)); if (editSet >= 0) applySetEdit(); commit(); render(); renderRestPrep(restCtl.view()); syncRestNext();
    });
  }
  /* No aria-label: visible text is the name (Label-in-Name, v353). */
  [{id:"loadVal",fn:editLoad},{id:"repVal",fn:editReps}].forEach(function(x){
    var m=/** @type {HTMLElement} */ (document.getElementById(x.id).parentNode);
    m.tabIndex=0; m.setAttribute("role","button");
    m.onclick=x.fn; m.onkeydown=function(ev){ if(ev.key==="Enter"||ev.key===" "){ev.preventDefault(); x.fn();} };
  });

  /* trend sparkline is opt-in — reclaims vertical space on short phones */
  document.getElementById("trendToggle").onclick = function () {
    appEl.classList.toggle("show-trend");
    renderSpark();
  };

  /* Rest "Up next" must match the next set — refresh after prep steppers. */
  function nextUpText() {
    var s = curSt(), e = ex(), wl = workingLoad(s), list = DAYS[cur].ex, t = "";
    if (s.done >= effSets(e)) {
      var i = Rest.nextLift(idx, list.length, firstOpen(idx + 1), firstOpen(0)), n = i >= 0 ? list[i] : null, l = "", nm = n ? n.n : "";
      if (n) {
        var q = st(cur, i), w;
        nm = q.swapAlt ? q.swapAlt : n.n;
        if (q.swapAlt) { w = workingLoad(q); l = w > 0 ? " · Load " + w : " · start light"; }
        else if (n.assist) l = q.load > 0 ? " · help " + q.load : " · bodyweight";
        else if (n.load === null) l = q.load > 0 ? " · Load " + q.load : " · start light";
        else if (n.load === 0) l = " · bodyweight";
        else l = " · Load " + q.load;
      }
      t = n ? "Up next — " + nm + " · " + effSets(n) + " × " + n.r + (n.top > n.r ? "–" + n.top : "") + l : "Last lift done — " + (s.swapAlt || e.n) + " · workout complete";
    } else {
      t = "Up next — " + (s.swapAlt || e.n) + " · Set " + (s.done + 1) + " of " + effSets(e) + " · " + s.reps + " " + pl(s.reps, "rep") +
        (s.swapAlt ? (wl > 0 ? " · load " + wl : " · start light")
          : e.assist ? " · " + assistWord(s.load)
            : (e.load === null ? (s.load > 0 ? " · load " + s.load : " · start light") : (e.load === 0 ? " · bodyweight" : " · load " + s.load)));
    }
    return t;
  }

  /* -- set done -- */
  document.getElementById("doneBtn").onclick = function () {
    var e = ex(), s = curSt();
    /* Day-switch guard (v159): a date-dated session mis-dates another day. */
    var actDay = payload.active && payload.active.day;
    if (actDay && actDay !== cur) {
      hintText = "This is " + (DAY_LABEL[cur] || "another day") + "'s lift, but the session is " +
        (DAY_LABEL[actDay] || actDay) + " — switch back to log sets.";
      hintGood = false;
      render();
      return;
    }
    if (editSet >= 0) { finishEdit(); return; }
    if (s.done >= Gym.SETS_MAX) {
      hintText = "Set limit reached — " + Gym.SETS_MAX + " per lift.";
      hintGood = false;
      render();
      return;
    }
    var wasComplete = s.done >= effSets(e);
    /* working load follows the swap mode (B6-07) */
    var wl = workingLoad(s);
    /* snapshot history before this set so the PR check excludes it */
    var priorHist = priorEntries();
    var prevBest = -Infinity, hi, hj, topEntry;
    for (hi = 0; hi < priorHist.length; hi++) {
      topEntry = topSetOf(e, Stats.entrySets(priorHist[hi]), priorHist[hi]);
      if (topEntry) prevBest = Math.max(prevBest, metricForEntry(e, priorHist[hi], topEntry.load || 0, topEntry.reps || 0));
      else prevBest = Math.max(prevBest, metricForEntry(e, priorHist[hi], priorHist[hi].load || 0, priorHist[hi].reps || 0));
    }
    /* today's banked sets are today's PR — no new PR at a lighter load (B5-08) */
    for (hj = 0; hj < (s.sets || []).length; hj++) {
      prevBest = Math.max(prevBest, metricForLive(e, s, s.sets[hj].load || 0, s.sets[hj].reps || 0));
    }

    s.sets = s.sets || [];
    s.sets.push({ load: wl, reps: s.reps, rir: s.rir, t: Date.now() }); // N10: every set is timestamped
    if (s.guess) delete s.guess; // N8: the first real set retires the guess mark
    s.done = s.sets.length;
    s.lastRir = s.rir;
    if (s.reps >= e.top && s.rir >= e.rir) s.topHits++;

    hintText = ""; hintGood = false;
    var finished = !wasComplete && s.done >= effSets(e);
    var restNote = "";
    var newMetric = metricForLive(e, s, wl, s.reps);

    /* a PR beats the progression nudge — celebrate it first */
    if (prevBest > -Infinity && newMetric > prevBest) {
      hintText = "New PR — " + (wl > 0
        ? (s.swapAlt ? swLoadLabel(wl) : e.assist ? "help " + wl : loadLabel(wl, e)) + " × " + s.reps + " (est. 1RM " + Math.round(newMetric) + ")"
        : s.reps + " " + pl(s.reps, "rep"));
      hintGood = true;
    }

    if (finished && e.partial && s.lastRir <= 1 && !s.swapAlt) {
      /* partials cue: the original movement's evidence (B6-07) */
      restNote = "partials";
    } else if (!hintText && finished && s.topHits >= 1 && s.reps >= e.top && s.lastRir >= e.rir) {
      hintText = e.n + ": top reps at target RIR — do it again next session to add weight.";
      hintGood = true;
    }

    /* bank set array on completion/extra sets */
    bankLift(cur, idx);

    var nextText = nextUpText();
    commit();
    apply(restCtl.start(restDuration(e.rest, s.rir), (s.swapAlt || e.n) + " — set " + Math.min(s.done, effSets(e)) + " done", s.done >= effSets(e), restNote, nextText, hintText));

    ensureAudio();
    if (navigator.vibrate) navigator.vibrate(10);
    if (!sInt) startSessionTimer();
    keepAwake();
    render();
    restClock.focus();
  };

  /* tap a completed set to correct it with the same adjusters */
  document.getElementById("setLog").addEventListener("click", function (ev) {
    var row = ev.target.closest("[data-set]");
    if (!row) return;
    startEdit(parseInt(row.getAttribute("data-set"), 10));
  });
  document.getElementById("setLog").addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    var row = ev.target.closest("[data-set]");
    if (!row) return;
    ev.preventDefault();
    startEdit(parseInt(row.getAttribute("data-set"), 10));
  });

  /* apply suggested load */
  var applyLoadBtn = document.getElementById("applyLoad");
  applyLoadBtn.onclick = function () {
    var v = parseFloat(applyLoadBtn.getAttribute("data-load"));
    if (!isNaN(v)) { curSt().load = v; if (editSet >= 0) applySetEdit(); commit(); render(); syncRestNext(); }
  };

  /* restart this lift: clear its sets, keep the working weight (two taps) */
  function doRestartLift() {
    resetEdit(); planMsg = ""; timerIdle("", "");
    var snapOk = Gym.snapshot(payload, "pre-restart-lift");
    Gym.resetLift(payload, cur, idx);
    if (!snapOk) { hintText = "Sets cleared (no undo copy — storage full)"; hintGood = false; }
    commit(); render();
    var ae = document.activeElement;
    if (!ae || ae === document.body || ae.disabled || !ae.getClientRects().length) {
      var ft = view === "lift" ? document.getElementById("doneBtn") : liftList.querySelector(".liftrow.now") || liftList.querySelector(".liftrow");
      if (ft && ft.getClientRects().length) ft.focus();
    }
  }
  resetLiftBtn.onclick = function () { twoTap(this, "Tap again to restart", doRestartLift); };

  /* B6-07 + N14: one swap control; locks once sets exist. */
  function lastSwapLoad(name) {
    var hist = (payload.liftHistory || {})[cur + ":" + idx] || [];
    for (var i = hist.length - 1; i >= 0; i--) {
      var en = hist[i];
      if (en && en.swap === name) {
        if (typeof en.load === "number" && en.load > 0) return en.load;
        if (en.sets && en.sets.length && typeof en.sets[en.sets.length - 1].load === "number") return en.sets[en.sets.length - 1].load;
      }
    }
    return null;
  }
  function chooseSwap(name) {
    var s = curSt();
    if ((s.sets || []).length > 0) return;
    stashSwapLoad(s);
    s.swapAlt = name;
    /* alternate load: memory, last banked, else 0 */
    var mem = s.swapLoads && typeof s.swapLoads[name] === "number" ? s.swapLoads[name] : null;
    var seed = mem !== null ? mem : lastSwapLoad(name);
    s.swapLoad = seed !== null ? seed : 0;
    swapOpen = false;
    hintText = ""; hintGood = false;
    commit();
    render();
    renderRestPrep(restCtl.view());
  }
  document.getElementById("swapBtn").onclick = function () {
    var s = curSt();
    if ((s.sets || []).length > 0) return;
    if (s.swapAlt) {
      stashSwapLoad(s);
      s.swapAlt = null;
      swapOpen = false;
      hintText = ""; hintGood = false;
      commit();
      render();
      renderRestPrep(restCtl.view());
      return;
    }
    swapOpen = !swapOpen;
    render();
  };

  /* pre-fill not-yet-started lifts from history */
  document.getElementById("planBtn").onclick = function () {
    var list = DAYS[cur].ex, up = 0, down = 0, keep = 0, manual = 0;
    list.forEach(function (e, i) {
      var s = st(cur, i);
      if (s.done > 0) return; // never overwrite an in-progress lift
      if (s.swapAlt) return; // swapped — s.load dormant (B6-07)
      var dflt = e.load === null ? 0 : (e.load || 0);
      if (s.load !== dflt) { manual++; return; } // an explicit load (or an earlier plan) wins
      var p = planFor(e, Gym.series(payload, cur, i).filter(progressionEntry));
      if (p.action === "none") return;
      if (p.action === "up") up++;
      else if (p.action === "deload") down++;
      else keep++;
      /* B6-09: a planned load is taken 10% lighter during a deload week */
      var planned = (deloadActive(payload) && p.load != null && (p.load > 0 || e.assist)) ? deloadLoad(e, p.load) : p.load;
      if (planned != null) s.load = planned;
    });
    planMsg = (up || down)
      ? "Planned" + (up ? " +" + up : "") + (down ? " · reset " + down : "")
      : (manual > 0 || !keep ? "Planned · no changes" : "Planned · all keep");
    commit(); render(); syncRestNext();
  };

  /* -- finish workout + one-screen summary -- */
  function nextTrainingGap() {
    /* next after finished cur, not today; gap counts from today */
    var order = DAY_KEYS, orderDow = { fri: 5, sat: 6, sun: 0, mon: 1 };
    var day = order[(order.indexOf(cur) + 1) % order.length];
    var gap = (orderDow[day] - new Date().getDay() + 7) % 7;
    return { day: day, gap: gap };
  }
  var sumFocus = null;
  function showSummary(entry) {
    if (!summary) return;
    sumFocus = document.activeElement;
    var list = DAYS[cur].ex, sets = 0, vol = 0, i;
    for (i = 0; i < list.length; i++) {
      var s = st(cur, i);
      /* value live sets like bankLift/stats (CSV parity; dormant lift = 0). */
      sets += s.done;
      var val = liftValuation(list[i], s);
      vol += Stats.entryVolume({ sets: s.sets || [], load: s.load, reps: s.reps, setsDone: s.done || 0, bw: val.bw, assist: val.assist }, payload.bodyweight);
    }
    vol = Math.round(vol);
    /* session date, not wall clock; v405 sid rule — see finishSid. */
    var sessionDay = Gym.sessionDate(payload);
    var finishSid = entry ? entry.id : (payload.active && payload.active.id);
    var prs = Stats.personalRecords(payload, DAYS, progressMetric).filter(function (p) { return p.sid ? p.sid === finishSid : p.date === sessionDay; }).length;
    var dur = entry && typeof entry.durationSec === "number" ? entry.durationSec : Gym.sessionElapsedSec(payload);
    /* P8: title the partial case honestly — count the lifts that are done */
    var doneLifts = 0;
    for (i = 0; i < list.length; i++) if (st(cur, i).done >= effSets(list[i])) doneLifts++;
    document.getElementById("sumTitle").textContent = doneLifts < list.length
      ? (DAY_LABEL[cur] || "") + " — partial, " + doneLifts + " of " + list.length + " lifts"
      : (DAY_LABEL[cur] || "") + " workout complete";
    document.getElementById("sumDuration").textContent = dur ? fmt(dur) : "—";
    document.getElementById("sumSets").textContent = String(sets);
    document.getElementById("sumSetsLabel").textContent = pl(sets, "set");
    document.getElementById("sumVol").textContent = Stats.compactVol(vol) + " lb";
    document.getElementById("sumPrs").textContent = prs ? prs + " new" : "—";
    document.getElementById("sumPrsLabel").textContent = prs === 1 ? "PR" : "PRs";
    var nx = nextTrainingGap();
    var txt = "Next " + (DAY_LABEL[nx.day] || "session") + (nx.gap > 0 ? " in " + nx.gap + "d" : "");
    if (Gym.backupDue(payload)) txt += " · Back up tonight";
    document.getElementById("sumNext").textContent = txt;
    /* N10/R4: estimate-vs-actual, full days only. */
    var estEl = document.getElementById("sumEst");
    if (estEl) {
      if (learnedCal() && doneLifts === list.length && dur) {
        estEl.hidden = false;
        estEl.textContent = "Estimated " + dayMins(cur, calOpts()) + " min · Actual " + Math.round(dur / 60) + " min";
      } else estEl.hidden = true;
    }
    summary.hidden = false;
    var b = document.getElementById("sumDone");
    if (b) b.focus();
  }
  function finishWorkout() {
    resetEdit(); planMsg = "";
    if (payload.active && payload.active.day !== cur) { cur = payload.active.day; idx = 0; }
    timerIdle("", "Workout complete — nice work."); // a live rest must not outlive the workout
    if (sInt) pauseSession();
    /* a partial finish banks every lift with sets (v386 shared banker) */
    Gym.bankSessionLifts(payload, DAYS, bankDeps());
    var entry = Gym.finalizeSession(payload);
    commit();
    render(); syncClock();
    showSummary(entry);
    refreshCalibration(); // after summary reads prior values
  }
  document.getElementById("finishBtn").onclick = finishWorkout;
  document.getElementById("continueBtn").onclick = function () {
    if (payload.active && payload.active.day && payload.active.day !== cur) switchDay(payload.active.day);
    var first = firstOpen(0);
    if (first >= 0) openLift(first);
  };
  function closeSummary() {
    var back = sumFocus; sumFocus = null;
    if (back && document.contains(back) && back.getClientRects().length) back.focus();
    summary.hidden = true;
  }
  function afterSummaryClose() {
    closeSummary(); render();
    /* v416: schedule BEFORE the focus guard. */
    scheduleDischarge();
    var ae = document.activeElement;
    if (ae && ae !== document.body && !summary.contains(ae) && ae.getClientRects().length) return;
    var t = [document.getElementById("continueBtn"), document.getElementById("finishBtn"), menuBtn].find(function (b) { return b && !b.hidden && b.getClientRects().length; });
    if (t) t.focus();
  }
  document.getElementById("sumDone").onclick = afterSummaryClose;
  document.getElementById("sumClose").onclick = afterSummaryClose;
  summary.addEventListener("click", function (ev) { if (ev.target === summary) afterSummaryClose(); });
  summary.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") { ev.stopPropagation();afterSummaryClose(); return; }
    if (ev.key !== "Tab") return;
    var items = summary.querySelectorAll("button:not([hidden]), input:not([hidden]), [href]");
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  /* ── navigation ── */
  /* Manual switches cancel pending auto-advance. */
  function cancelPendingAdvance() { restCtl.cancelPendingAdvance(); }
  /* leaving mid-edit restores working values. */
  function resetEdit() {
    disarmTwoTap();
    var s = curSt();
    if (editSetOrig && s && s.sets && editSet >= 0 && s.sets[editSet]) { s.sets[editSet] = editSetOrig; bankLift(cur, idx); }
    if (editBackup && s) { setWorkingLoad(s, editBackup.load); s.reps = editBackup.reps; s.rir = editBackup.rir; }
    editSet = -1; editBackup = null; editSetOrig = null; swapOpen = false;
    hintText = ""; hintGood = false;
  }
  function showDay() {
    var left = idx;
    cancelPendingAdvance();
    resetEdit(); view = "day"; commit(); render();
    /* focus the row the user left */
    var row = liftList.querySelector('.liftrow[data-i="' + left + '"]');
    if (row) row.focus();
    /* N3 v416: schedule only. */
    scheduleDischarge();
  }
  function showProgress() {
    cancelPendingAdvance();
    resetEdit(); view = "progress"; commit(); render();
    var head = document.getElementById("progTitle");
    if (head) head.focus();
    scheduleDischarge();
  }
  function openLift(i) {
    if (i < 0 || i >= DAYS[cur].ex.length) return;
    cancelPendingAdvance(); resetEdit();
    idx = i; view = "lift"; commit(); render();
    var ft=document.getElementById("exName");if(!ft||!ft.getClientRects().length)ft=detailsBtn;if(ft&&ft.getClientRects().length)ft.focus(); /* v395: rest-quiet hides #exName */
    scheduleDischarge();
  }
  function navigateLift(delta) {
    var n = idx + delta;
    if (n < 0 || n >= DAYS[cur].ex.length) return;
    cancelPendingAdvance(); resetEdit();
    idx = n; commit(); render();
    var ft=document.getElementById("exName");if(!ft||!ft.getClientRects().length)ft=detailsBtn;if(ft&&ft.getClientRects().length)ft.focus(); /* v395: rest-quiet hides #exName */
    scheduleDischarge();
  }
  document.getElementById("backBtn").onclick = showDay;
  document.getElementById("progressBtn").onclick = showProgress;
  liftList.addEventListener("click", function (ev) {
    var row = ev.target.closest(".liftrow"); if (!row) return;
    openLift(parseInt(row.getAttribute("data-i"), 10));
  });
  liftList.addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    var row = ev.target.closest(".liftrow"); if (!row) return;
    ev.preventDefault(); openLift(parseInt(row.getAttribute("data-i"), 10));
  });
  document.getElementById("prevLift").onclick = function () { navigateLift(-1); };
  document.getElementById("nextLift").onclick = function () { navigateLift(1); };
  /* N12: ‹ › chevrons cycle days via switchDay (N24). */
  function switchDay(d) {
    /* reset edit before switching (B5-05: backup restores into curSt()). */
    cancelPendingAdvance();
    resetEdit(); clearUndo();
    cur = d;
    if (payload.active && payload.active.status !== "complete" && !Gym.activeHasData(payload)) payload.active.day = d;
    idx = 0; view = "day"; planMsg = "";
    var open = firstOpen(0);
    idx = open >= 0 ? open : 0;
    commit(); render();
    /* N3 v416: schedule only. */
    scheduleDischarge();
  }
  function stepDay(dir) {
    var i = DAY_KEYS.indexOf(cur);
    switchDay(DAY_KEYS[(i + dir + DAY_KEYS.length) % DAY_KEYS.length]);
  }
  document.getElementById("dayPrev").onclick = function () { stepDay(-1); };
  document.getElementById("dayNext").onclick = function () { stepDay(1); };

  /* backup modal */
  var lastFocus = null;
  var mqSheet = window.matchMedia("(max-width:560px)");
  var mqReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  /* ── sheet drag U126 (v360): 1:1 track, flick/35% dismiss. */
  var drag = null, sheetSeq = 0, sheetPendingBack = null;
  function sheetCard() { return /** @type {HTMLElement} */ (modal.querySelector(".modal-card")); }
  function sheetDim(p) { modal.style.background = p >= 1 ? "rgba(0,0,0,0)" : "rgba(0,0,0," + (0.6 * (1 - p)).toFixed(3) + ")"; }
  function sheetSettleDone(seq, card, close) {
    if (seq !== sheetSeq) return; // a newer interaction owns the sheet
    if (card) { card.classList.remove("sheet-settle", "sheet-snap", "dragging"); card.style.transform = ""; card.style.transition = ""; }
    modal.style.background = ""; modal.style.transition = "";
    if (close) {
      var back = sheetPendingBack; sheetPendingBack = null;
      sheetFinishClose(back);
    }
  }
  function sheetSettle(card, ms, close) {
    var seq = ++sheetSeq;
    var dur = parseFloat(getComputedStyle(card).transitionDuration) || 0;
    if (!dur) { sheetSettleDone(seq, card, close); return; } // reduced motion: instant
    var fired = false;
    var done = function () { if (fired) return; fired = true; sheetSettleDone(seq, card, close); };
    var onEnd = function (ev) {
      /* descendant transitions bubble; only the card's own transform settles */
      if (ev.target !== card || ev.propertyName !== "transform") return;
      card.removeEventListener("transitionend", onEnd);
      done();
    };
    card.addEventListener("transitionend", onEnd);
    setTimeout(function () { card.removeEventListener("transitionend", onEnd); done(); }, ms + 80);
  }
  function sheetFinishClose(back) {
    if (drag) { try { drag.card.releasePointerCapture(drag.id); } catch (e) {} drag = null; } // never hide with a drag armed
    if (back && document.contains(back) && back.getClientRects().length) back.focus();
    if (modal.contains(document.activeElement) && menuBtn && menuBtn.getClientRects().length) menuBtn.focus();
    if (modal.contains(document.activeElement) && document.activeElement) document.activeElement.blur();
    modal.hidden = true;
    /* N3 v416: schedule only — coalesce may still be busy. */
    scheduleDischarge();
  }
  function openModal() {
    lastFocus = document.activeElement;
    modal.hidden = false; hideMsg(); updateFoot(); initNotify(); renderCalib(); renderSplit();
    var card = sheetCard();
    if (card && mqSheet.matches && !mqReduce.matches) {
      /* slide up from the bottom edge — dismiss and enter share one axis */
      sheetPendingBack = null; // an abandoned close's focus restore is moot now
      card.classList.remove("sheet-settle", "sheet-snap", "dragging");
      card.style.transition = "none";
      card.style.transform = "translateY(" + (card.offsetHeight + 40) + "px)";
      void card.offsetHeight; // commit the off-screen start before the settle
      card.classList.add("sheet-settle");
      card.style.transition = "";
      card.style.transform = "";
      sheetSettle(card, 500, false);
    }
    var first = modal.querySelector(".modalbtn, .modalclose");
    if (first) first.focus();
  }
  function closeModal() {
    disarmTwoTap();
    if (!modal.hidden && mqSheet.matches && !mqReduce.matches && sheetCard()) {
      /* slide the sheet out along its entrance axis, then finish the close */
      var card = sheetCard();
      if (drag) { // a close during a drag wins: stop tracking, slide out from the dragged spot
        var d = drag; drag = null;
        try { d.card.releasePointerCapture(d.id); } catch (e) {}
      }
      card.classList.remove("dragging", "sheet-snap");
      if (sheetPendingBack === null) sheetPendingBack = lastFocus; // a double close must not drop the restore
      lastFocus = null;
      card.classList.add("sheet-settle");
      card.style.transform = "translateY(" + (card.offsetHeight + 40) + "px)";
      sheetSettle(card, 500, true);
      return;
    }
    var back = lastFocus; lastFocus = null;
    sheetFinishClose(back);
  }
  modal.addEventListener("pointerdown", function (ev) {
    if (!mqSheet.matches || mqReduce.matches || drag) return;
    var t = ev.target, hit = null;
    if (t.closest && t.closest(".grabber")) hit = t.closest(".grabber");
    else if (t.closest && t.closest(".modal-head") && !t.closest("button") && !t.closest("input")) hit = t;
    if (!hit) return;
    var card = sheetCard();
    if (!card) return;
    var baseY = 0;
    var m = getComputedStyle(card).transform;
    if (m && m !== "none") { try { baseY = new DOMMatrix(m).m42; } catch (e) { baseY = 0; } }
    if (sheetPendingBack !== null) { lastFocus = sheetPendingBack; sheetPendingBack = null; } // caught mid-close
    drag = { id: ev.pointerId, startY: ev.clientY, baseY: baseY, dy: 0, lastY: ev.clientY, lastT: ev.timeStamp || Date.now(), vel: 0, card: card };
    sheetSeq++; // any pending settle callback is now stale
    /* freeze at the grabbed spot before dropping the transition (v360). */
    card.style.transform = "translateY(" + baseY + "px)";
    card.classList.remove("sheet-settle", "sheet-snap");
    card.classList.add("dragging");
    try { card.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  }, { passive: false });
  modal.addEventListener("pointermove", function (ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var dy = ev.clientY - drag.startY + drag.baseY;
    if (dy < 0) dy *= 0.2; // rubber-band above the rest position
    drag.dy = dy;
    drag.card.style.transform = "translateY(" + dy + "px)";
    sheetDim(Math.min(Math.max(dy / (drag.card.offsetHeight || 1), 0), 1));
    var now = ev.timeStamp || Date.now(), dt = now - drag.lastT;
    if (dt > 0) drag.vel = drag.vel * 0.6 + ((ev.clientY - drag.lastY) / dt) * 1000 * 0.4; // px/s
    drag.lastY = ev.clientY; drag.lastT = now;
    ev.preventDefault();
  }, { passive: false });
  function sheetUp(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var d = drag; drag = null;
    d.card.classList.remove("dragging");
    var h = d.card.offsetHeight || 1;
    if (d.dy > 0 && (d.dy > Math.max(h * 0.35, 60) || d.vel > 600)) {
      sheetDim(1);
      closeModal(); // the same slide-out finish as every other close path
    } else {
      d.card.classList.add("sheet-snap");
      d.card.style.transform = "";
      modal.style.transition = "background-color .3s cubic-bezier(.32,.72,0,1)";
      modal.style.background = "";
      sheetSettle(d.card, 300, false);
    }
  }
  modal.addEventListener("pointerup", sheetUp, { passive: false });
  modal.addEventListener("pointercancel", sheetUp, { passive: false });
  document.addEventListener("keydown",ev=>{if(ev.key==="Escape"&&modal.hidden&&summary.hidden){if(appEl.classList.contains("resting")&&appEl.classList.contains("show-details")){setRestDetails(false);detailsBtn.focus();return}if(view==="progress")showDay();else if(swapOpen&&view==="lift"){swapOpen=!1;render();document.getElementById("swapBtn").focus()}}});
  modal.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") { ev.stopPropagation();closeModal(); return; }
    if (ev.key !== "Tab") return;
    var items = modal.querySelectorAll("button:not([hidden]), label.modalbtn, input:not([hidden])");
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });
  function hideMsg() { document.getElementById("modalMsg").textContent = ""; }
  function setMsg(t) { document.getElementById("modalMsg").textContent = t; }
  function updateFoot() {
    var age = Gym.backupAgeDays(payload), sc = Stats.sessionCount(payload);
    var b = age === null ? "never backed up" : (age === 0 ? "backed up today" : "backed up " + age + "d ago");
    document.getElementById("modalFoot").textContent = "v" + Gym.CURRENT + " · " + (typeof GYM_VERSION === "string" ? GYM_VERSION : "dev") + " · " + sc + " " + pl(sc, "workout") + " · " + b;
    /* support line: app box, viewport, safe-area insets, mode */
    var sf = document.getElementById("screenFoot");
    if (sf) {
      var appBox = document.getElementById("app");
      var cs = getComputedStyle(appBox);
      var vp = window.innerHeight;
      var vv = window.visualViewport ? Math.round(window.visualViewport.height) : vp;
      var safeTop = Math.round(parseFloat(cs.paddingTop) - 12);
      var safeBot = Math.round(parseFloat(cs.paddingBottom) - 12);
      var mode = "browser";
      if ((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        /** @type {any} */ (window.navigator).standalone === true) mode = "standalone";
      sf.textContent = "Screen " + screen.width + "×" + screen.height +
        " · app " + Math.round(appBox.getBoundingClientRect().height) +
        " · vp " + vp + "/" + vv + " · safe " + safeTop + "/" + safeBot + " · " + mode;
    }
    menuBtn.classList.toggle("needs-backup", Gym.backupDue(payload));
    var snapBtn = document.getElementById("restoreSnapshot");
    if (snapBtn) {
      var stk = Gym.readSnapshotStack();
      if (!stk.undo.length && !stk.redo.length) {
        snapBtn.hidden = true;
        snapBtn.textContent = "Undo last reset / restore";
      } else {
        snapBtn.hidden = false;
        /* v418: nextDir = next offer */
        var redoing = stk.nextDir === "redo" && stk.redo.length > 0;
        var snap = redoing ? stk.redo[0] : stk.undo[0];
        // name the snapshot: what it was and when it was taken (B3-20)
        var when = snap.at ? fmtDate(Gym.dateKey(new Date(snap.at))) : "";
        if (!redoing) {
          var label = String(snap.label || "last change").replace(/^pre-/, "").replace(/-/g, " ");
          label = label.charAt(0).toUpperCase() + label.slice(1);
          var more = stk.undo.length > 1 ? " · " + (stk.undo.length - 1) + " more saved" : "";
          snapBtn.textContent = "Undo " + label + (when ? " (" + when + ")" : "") + more;
        } else {
          var rmore = stk.redo.length > 1 ? " · " + (stk.redo.length - 1) + " more to redo" : "";
          snapBtn.textContent = "Redo snapshot restore" + (when ? " (" + when + ")" : "") + rmore;
        }
      }
    }
    renderBw();
    renderDeload();
    renderSplit();
  }
  function exportWithFreshBackup() {
    Gym.markBackup(payload);
    var json = Gym.exportPayload(payload);
    commit(); updateFoot();
    if (view === "day") renderDay(); // clear overdue banner
    return json;
  }
  menuBtn.onclick = openModal;
  /* B5-04 */
  document.getElementById("backupBarSave").onclick = downloadBackup;
  document.getElementById("backupBarDismiss").onclick = function () { backupDismissed = true; backupMsg = ""; renderDay(); menuBtn.focus(); };
  document.getElementById("modalClose").onclick = closeModal;
  modal.addEventListener("click", function (ev) { if (ev.target === modal && !drag) closeModal(); });
  document.getElementById("exportCopy").onclick = function () {
    var prevBak = payload.lastBackup, json = exportWithFreshBackup();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json).then(function () { setMsg("Backup copied to clipboard ✓"); }, function () {
        payload.lastBackup = prevBak; commit(); updateFoot(); render();
        setMsg("Copy blocked — use Download JSON");
      });
    } else { downloadText(json, "gym-backup-" + Gym.dateKey() + ".json", "application/json"); setMsg("Backup downloaded ✓"); }
  };
  function downloadText(text, name, type) {
    var blob = new Blob([text], { type: type || "text/plain" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }
  function downloadBackup() {
    downloadText(exportWithFreshBackup(),"gym-backup-"+Gym.dateKey()+".json","application/json");
    setMsg("Backup downloaded ✓"); backupMsg = "Backup downloaded ✓"; renderDay();
  }
  document.getElementById("exportDownload").onclick = downloadBackup;
  document.getElementById("exportCsv").onclick = function () {
    downloadText(Stats.toCsv(payload, DAYS), "gym-" + Gym.dateKey() + ".csv", "text/csv");
    setMsg("CSV exported ✓");
  };
  function summaryText() {
    var sessions = Stats.sessionCount(payload), sets = Stats.setsRecorded(payload);
    var vol = Math.round(Stats.totalVolume(payload));
    return "Gym — " + sessions + " " + pl(sessions, "workout") + " · " + sets + " " + pl(sets, "set") + " · " + vol + " lb tonnage";
  }
  document.getElementById("shareSummary").onclick = function () {
    var text = summaryText();
    if (navigator.share) {
      navigator.share({ title: "Gym", text: text }).then(function () { setMsg("Shared ✓"); }, function () { setMsg("Share cancelled"); });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { setMsg("Summary copied ✓"); }, function () { setMsg("Share not available"); });
    } else { setMsg("Share not available"); }
  }; /* shareSummary */

  /* Restore (replace) is destructive (B3-22 two-tap arm, stable reference). */
  var replaceBtn = document.getElementById("replaceBtn"), replaceFile = document.getElementById("replaceFile");
  var openReplacePicker = function () { replaceFile.click(); };
  replaceBtn.onclick = function () { twoTap(this, "Tap again to replace", openReplacePicker); };
  /* Import button clicks the hidden file input (keyboard path). */
  document.getElementById("importBtn").onclick = function () { document.getElementById("importFile").click(); };
  /* Import size guard (B3-17): reject before reading. */
  var MAX_IMPORT_SIZE = 5000000; // 5 MB
  function rejectOversized(ev) {
    setMsg("File too large — backups must be under 5 MB");
    ev.target.value = "";
  }
  function saveResult(snapOk) { return saveFailed ? " — NOT saved — storage full; export now" : staleSaved ? " — not saved (another tab is newer; reload)" : " ✓" + (snapOk ? "" : " (no undo copy — storage full)"); }
  function ent(n) { return n === 1 ? "entry" : "entries"; }
  function pl(n, w) { return w + (n === 1 ? "" : "s"); }
  replaceFile.addEventListener("change", function (ev) {
    var f = ev.target.files && ev.target.files[0]; if (!f) return;
    if (f.size > MAX_IMPORT_SIZE) { rejectOversized(ev); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var imported = Gym.importRaw(String(reader.result));
        resetEdit(); planMsg = ""; timerIdle("", ""); // old DAYS first
        var snapOk = Gym.snapshot(payload, "pre-restore");
        applySplit(imported); // a backup carries its own split — reconcile against it
        var restored = Gym.reconcile(imported, DAYS);
        adoptStoredStamp(); /* v389: user-intended replace wins over storage */
        payload = restored;
        Gym.rollSession(payload, Gym.todayDay(splitMode()), null, rollBank());
        rehomeSessionDay();
        cur = payload.cur; idx = payload.idx;
        if (!DAYS[cur]) cur = "fri";
        if (idx >= DAYS[cur].ex.length) idx = 0;
        clearUndo(); view = "day";
        render(); syncClock(); commit(); updateFoot();
        setMsg((restored.salvaged ? "Recovered " + restored.salvaged.recovered + " " + ent(restored.salvaged.recovered) + " from a damaged backup" : "Backup restored") + " — current data replaced" + saveResult(snapOk));
      } catch (e) { setMsg(/newer version/.test(e.message) ? "That backup is from a newer version of the app — reload the app, then try again" : "Restore failed — not a Gym backup"); }
    };
    reader.readAsText(f);
    ev.target.value = "";
  });
  document.getElementById("importFile").addEventListener("change", function (ev) {
    var f = ev.target.files && ev.target.files[0]; if (!f) return;
    if (f.size > MAX_IMPORT_SIZE) { rejectOversized(ev); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        /* v401: validate before abandoning the live edit (U17/U22/U28). */
        Gym.prepareMerge(String(reader.result));
        resetEdit(); planMsg = ""; timerIdle("", "");
        var stats = { added: 0, collisions: 0 };
        var merged = Gym.importMerge(payload, String(reader.result), stats);
        var snapOk = Gym.snapshot(payload, "pre-merge");
        adoptStoredStamp(); /* v389: user-intended replace wins over storage */
        payload = Gym.reconcile(merged, DAYS); cur = payload.cur; idx = payload.idx;
        if (!DAYS[cur]) cur = "fri";
        if (idx >= DAYS[cur].ex.length) idx = 0;
        clearUndo(); view = "day";
        render(); syncClock(); commit(); updateFoot();
        var mg = stats.added ? "+" + stats.added + " new " + pl(stats.added, "session") : "", sd = stats.collisions ? stats.collisions + " same-date kept the fuller copy" : "";
        setMsg((merged.salvaged ? "Recovered " + merged.salvaged.recovered + " " + ent(merged.salvaged.recovered) + " from a damaged backup — " : "") + "Merged: " + (mg && sd ? mg + ", " + sd : mg || sd || "no changes") + saveResult(snapOk));
      } catch (e) { setMsg(/newer version/.test(e.message) ? "That backup is from a newer version of the app — reload the app, then try again" : "Import failed — not a Gym backup"); }
    };
    reader.readAsText(f);
    ev.target.value = "";
  });

  /* -- rest-complete notifications (opt-in, best effort) -- */
  var NOTIFY_KEY = "gym-notify";
  function notifyOn() { try { return localStorage.getItem(NOTIFY_KEY) === "1"; } catch (e) { return false; } }
  function notifyAllowed() { return "Notification" in window && !!window.Notification && window.Notification.permission === "granted"; }
  function renderNotify() { var b = document.getElementById("notifyToggle"); if (b) b.textContent = "Rest notifications: " + (notifyOn() && notifyAllowed() ? "On" : "Off"); }
  function initNotify() { if (notifyOn() && !notifyAllowed()) { try { localStorage.setItem(NOTIFY_KEY, "0"); } catch (e) {} pushOff(); } renderNotify(); }
  document.getElementById("notifyToggle").onclick = function () {
    if (notifyOn()) { try { localStorage.setItem(NOTIFY_KEY, "0"); } catch (e) {} pushOff(); renderNotify(); return; }
    if (!("Notification" in window)) { setMsg("Notifications are not supported here"); return; }
    try {
      Notification.requestPermission().then(function (perm) {
        try { localStorage.setItem(NOTIFY_KEY, perm === "granted" ? "1" : "0"); } catch (e) {}
        renderNotify();
        if (perm !== "granted") setMsg("Not enabled — change in Settings");
        else pushOn();
      });
    } catch (e) { setMsg("Notifications are not available"); }
  };
  document.getElementById("calibReset").onclick = function () {
    try { localStorage.removeItem(CALIB_KEY); } catch (e) {}
    renderCalib();
    setMsg("Clock learning reset — starter values until 3 new timed sessions.");
  };
  /* SW/notify: heads-up + GO share the gym-rest tag. iOS ignores close() on a
     notification under 30 s (WebKit 309940), so auto-clear and stale clears
     retry at 32 s; each shown banner resets the timer (GO supersedes prep). */
  var restEndEst = 0, notifyCloseT = null, notifyHandle = null;
  var NOTIFY_TTL_MS = 32000;
  function closeRestNotification() {
    if (notifyHandle && notifyHandle.close) { try { notifyHandle.close(); } catch (e) {} notifyHandle = null; }
    if (!navigator.serviceWorker || !navigator.serviceWorker.ready) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (!reg || !reg.getNotifications) return;
      return reg.getNotifications({ tag: "gym-rest" }).then(function (list) {
        var i;
        for (i = 0; i < list.length; i++) { try { list[i].close(); } catch (e) {} }
      });
    }).catch(function () {});
  }
  function scheduleNotifyClose() {
    if (notifyCloseT) clearTimeout(notifyCloseT);
    notifyCloseT = setTimeout(function () {
      notifyCloseT = null;
      closeRestNotification();
    }, NOTIFY_TTL_MS);
  }
  function clearRestNotifications() {
    if (!notifyAllowed()) return;
    closeRestNotification();
    scheduleNotifyClose();
  }
  function notifyRestDone(kind) {
    if (!notifyOn() || !window.Notification || window.Notification.permission !== "granted" || !document.hidden) return;
    if (restEndEst && Date.now() - restEndEst > 20000) return;
    var title = kind === "prep" ? "Rest almost done — get ready" : "Rest done — GO";
    var opts = { body: restCtl.view().nextText || "Next set", tag: "gym-rest" };
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg && reg.showNotification) {
          notifyHandle = null;
          reg.showNotification(title, opts);
          scheduleNotifyClose();
        }
      }).catch(function () {});
      return;
    }
    try { notifyHandle = new Notification(title, opts); scheduleNotifyClose(); } catch (e) {}
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) clearRestNotifications();
  });

  /* -- Web Push (P2): away banners via worker (worker/README.md) -- */
  var PUSH_API = "https://gym-push.kmnace00.workers.dev";
  var PUSH_VAPID = "BGcLQOgsyVbUdYDML85oLfRD4RP9JbIPKbfSmMULCOoao4hh1pWHjplpp0SQiYAueoOagoyNLX3LlpRN1LE4NqM";
  /* push overrides are localhost-only (wrangler dev). */
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    try {
      PUSH_API = localStorage.getItem("gym-push-api") || PUSH_API;
      PUSH_VAPID = localStorage.getItem("gym-push-vapid") || PUSH_VAPID;
    } catch (e) {}
  }
  var PUSH_GO_DELAY = 4000; /* visible-page GO delay so the in-app cancel wins (restctl) */
  var pushRec = null, pushIntent = null, pushChain = null;
  function pushReady() { return !!(PUSH_API && PUSH_VAPID && pushRec && pushRec.id); }
  function loadPushRec() { try { pushRec = JSON.parse(localStorage.getItem("gym-push") || "null"); } catch (e) { pushRec = null; } }
  function savePushRec() { try { localStorage.setItem("gym-push", JSON.stringify(pushRec)); } catch (e) {} }
  function clearPushRec() { pushRec = null; try { localStorage.removeItem("gym-push"); } catch (e) {} }
  function pushKeyBytes() {
    var s = PUSH_VAPID.replace(/-/g, "+").replace(/_/g, "/");
    s += Array(((4 - s.length % 4) % 4) + 1).join("=");
    var b = atob(s), u = new Uint8Array(b.length), i;
    for (i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  /* one promise chain + monotonic seq (keepalive = cancels outlive page) */
  function pushPost(path, payload) {
    if (!pushReady()) return;
    /* two live pages share gym-push — take max(seq). */
    try {
      var stored = JSON.parse(localStorage.getItem("gym-push") || "null");
      if (stored && stored.id === pushRec.id && (stored.seq || 0) > (pushRec.seq || 0)) pushRec.seq = stored.seq;
    } catch (e) {}
    pushRec.seq = (pushRec.seq || 0) + 1;
    savePushRec();
    var body = JSON.stringify({ id: pushRec.id, seq: pushRec.seq, goAt: payload.goAt || 0, prepAt: payload.prepAt || 0, lift: payload.lift || "" });
    pushChain = (pushChain || Promise.resolve()).then(function () {
      var post = function () {
        return fetch(PUSH_API + path, {
          method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: body, keepalive: true, credentials: "omit"
        });
      };
      return post().then(function (r) {
        /* 404 = Worker dropped our sub (410 upstream) — stop pretending it works */
        if (r.status === 404) {
          clearPushRec();
          /* silent when user just switched off (own cancel 404s) */
          if (notifyOn()) { try { localStorage.setItem(NOTIFY_KEY, "0"); } catch (e) {} renderNotify(); if (!document.hidden) setMsg("Away pushes ended — tap the notifications toggle to re-arm"); }
          return undefined;
        }
        if (r.status >= 500) return post(); // one immediate retry; a lost schedule costs one banner
        return undefined;
      }).catch(function () {});
    }).catch(function () {});
  }
  /* banner lift line: exercise name first (Worker caps at 24 chars) */
  function pushLiftLine() {
    var p = (restCtl.view().nextText || "").replace(/^(Up next|Last lift done) —\s*/, "").split(" · ");
    var m = /^Set (\d+) of (\d+)$/.exec(p[1] || ""), d = m ? " · " + m[1] + "/" + m[2] : "";
    return (p[0] + (p[0].length + d.length <= 24 ? d : "")).replace(/[<>\\{}[\]`|]/g, "").replace(/\s+/g, " ").trim();
  }
  function applyPushEffect(e) {
    if (e.type === "pushSchedule") {
      pushIntent = { goAt: e.goAt, prepAt: e.prepAt || 0, lift: pushLiftLine() };
      /* hidden page fires GO at rest end; visible page delays so its cancel wins */
      pushPost("/api/schedule", {
        goAt: document.hidden ? e.goAt : e.goAt + PUSH_GO_DELAY,
        prepAt: document.hidden ? pushIntent.prepAt : 0,
        lift: pushIntent.lift
      });
    } else {
      pushIntent = null;
      pushPost("/api/cancel", {});
    }
  }
  document.addEventListener("visibilitychange", function () {
    if (!pushReady() || !pushIntent) return;
    if (document.hidden) {
      pushPost("/api/schedule", {
        goAt: pushIntent.goAt,
        prepAt: pushIntent.prepAt || 0,
        lift: pushIntent.lift
      });
    } else pushPost("/api/cancel", {});
  });
  function pushSubscribe(reg) {
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes() })
      .then(function (sub) {
        return fetch(PUSH_API + "/api/subscribe", {
          method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({ subscription: sub.toJSON() }), credentials: "omit"
        }).then(function (r) {
          if (r.ok) return r.json().catch(function () { return null; });
          return r.text().catch(function () { return ""; }).then(function (t) {
            var d = t.replace(/\s+/g, " ").trim();
            try { var j = JSON.parse(t); if (j && j.error) d = String(j.error).replace(/\s+/g, " ").trim(); } catch (err) {}
            throw new Error("HTTP " + r.status + (d ? ": " + d.slice(0, 60) : ""));
          });
        });
      })
      .then(function (out) {
        if (!out || !out.id) throw new Error("no id");
        /* reused endpoint keeps Worker's seq */
        pushRec = { id: out.id, seq: out.seq || 0 };
        savePushRec();
      });
  }
  function pushOn() {
    loadPushRec();
    if (!PUSH_API || !PUSH_VAPID || !navigator.serviceWorker || !navigator.serviceWorker.ready) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (!reg || !reg.pushManager) return null;
      /* no await before subscribe (iOS user activation) */
      return pushSubscribe(reg)
        .then(function () {
          var v = restCtl.view();
          if (v.phase === "active" && v.secs > 0) {
            var goAt = Date.now() + v.secs * 1000, lead = Gym.PRE_NOTIFY_SEC * 1000;
            pushIntent = { goAt: goAt, prepAt: v.secs > Gym.PRE_NOTIFY_SEC ? goAt - lead : 0, lift: pushLiftLine() };
            pushPost("/api/schedule", { goAt: goAt + PUSH_GO_DELAY, prepAt: 0, lift: pushIntent.lift });
          }
          return undefined;
        })
        .catch(function (e) {
          /* iOS rejects outside Home Screen — roll opt-in back */
          try { localStorage.setItem(NOTIFY_KEY, "0"); } catch (err) {} renderNotify();
          var n = e && e.name || "", m = e && e.message || "", h = n === "Error" && /^HTTP /.test(m);
          var d = h ? m : (n && n !== "Error" ? (m ? n + ": " + m : n) : m || n);
          setMsg(!h && /notallowed/i.test(n + m) ? "Away pushes need the app installed on the Home Screen" : "Away pushes failed" + (d ? " (" + d.slice(0, 80) + ")" : ""));
        });
    }).catch(function () {});
  }
  /* heal a revoked sub at launch (iOS fires no pushsubscriptionchange) */
  function pushResync() {
    loadPushRec();
    if (!pushReady() || !notifyOn() || !notifyAllowed()) return;
    if (!navigator.serviceWorker || !navigator.serviceWorker.ready) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (!reg || !reg.pushManager || !reg.pushManager.getSubscription) return null;
      return reg.pushManager.getSubscription().then(function (s) {
        if (s) return undefined;
        return pushSubscribe(reg).catch(function () {});
      });
    }).catch(function () {});
  }
  function pushOff() {
    pushIntent = null;
    if (pushRec && pushRec.id) pushPost("/api/cancel", {});
    clearPushRec();
    /* unsubscribe even if the cancel couldn't run — the Worker drops rows */
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) {
        if (!reg || !reg.pushManager || !reg.pushManager.getSubscription) return undefined;
        return reg.pushManager.getSubscription().then(function (s) { return s ? s.unsubscribe() : undefined; });
      }).catch(function () {});
    }
  }
  /* a reload loses the in-memory rest: clear the Worker's rows once per load */
  loadPushRec();
  if (pushRec && pushRec.id) pushPost("/api/cancel", {});
  pushResync();

  /* two-tap confirm (v367). */
  var armedFn = null, armedUntil = 0, armedBtn = null, armedT = null, armedNodes = null, armedAria = null;
  function restoreArmed() {
    if (!armedBtn) return;
    if (armedNodes) {
      armedBtn.textContent = "";
      for (var i = 0; i < armedNodes.length; i++) armedBtn.appendChild(armedNodes[i]);
    } else armedBtn.textContent = armedBtn.getAttribute("data-label");
    if (armedAria == null) armedBtn.removeAttribute("aria-label");
    else armedBtn.setAttribute("aria-label", armedAria);
  }
  function disarmTwoTap() {
    if (armedT) clearTimeout(armedT);
    armedT = null;
    restoreArmed();
    armedNodes = null; armedAria = null;
    armedFn = null; armedUntil = 0; armedBtn = null;
  }
  function twoTap(btn, confirmText, fn) {
    if (armedFn === fn && Date.now() < armedUntil) {
      /* restore the label only if fn left it armed (session pill repaints) */
      disarmTwoTap(); fn(); if (btn.textContent === confirmText) btn.textContent = btn.getAttribute("data-label"); return;
    }
    /* disarm first (B5-10) — a re-arm must not save confirm text as children */
    if (armedBtn) disarmTwoTap();
    armedBtn = btn;
    armedFn = fn; armedUntil = Date.now() + 2600;
    armedNodes = btn.childNodes.length ? Array.prototype.slice.call(btn.childNodes) : null;
    armedAria = btn.getAttribute("aria-label");
    if (!btn.getAttribute("data-label")) btn.setAttribute("data-label", btn.textContent);
    btn.textContent = confirmText;
    btn.setAttribute("aria-label", confirmText);
    armedT = setTimeout(function () {
      if (armedFn === fn) disarmTwoTap();
    }, 2600);
  }
  function doResetDay() {
    resetEdit(); planMsg = ""; timerIdle("", "");
    var snap = Gym.snapshot(payload, "pre-reset-day");
    Gym.resetDay(payload, cur); commit(); render(); updateFoot();
    setMsg("Day reset" + saveResult(snap));
  }
  function doClearAll() {
    resetEdit(); planMsg = ""; timerIdle("", "");
    var snap = Gym.snapshot(payload, "pre-clear");
    adoptStoredStamp(); /* v389: user-intended replace wins over storage */
    payload = Gym.emptyPayload(); cur = payload.cur; idx = 0; view = "day";
    applySplit(payload);
    clearUndo(); render(); syncClock(); commit(); updateFoot();
    setMsg("All training data cleared" + saveResult(snap));
  }
  document.getElementById("resetDay").onclick = function () { twoTap(this, "Tap again to reset day", doResetDay); };
  document.getElementById("clearAll").onclick = function () { twoTap(this, "Tap again to erase everything", doClearAll); };

  /* -- bodyweight + snapshot recovery -- */
  /* N17: persist on input (change can be swallowed); never clobber focus. */
  function saveBw(raw) {
    var v = parseFloat(raw);
    if (!(isFinite(v) && v >= 66 && v <= 700)) return false;
    v = Math.round(v * 10) / 10;
    if (payload.bodyweight === v && payload.bodyweightSet === true) return true;
    payload.bodyweight = v;
    payload.bodyweightSet = true;
    commit();
    return true;
  }
  function renderBw() {
    var inp = document.getElementById("bwInput");
    if (!inp || document.activeElement === inp) return;
    inp.value = String(payload && payload.bodyweight ? payload.bodyweight : 165);
  }
  /* B6-09: the deload controls only show the action that is available */
  function renderDeload() {
    var active = deloadActive(payload);
    var start = document.getElementById("deloadStart"), end = document.getElementById("deloadEnd");
    if (start) start.hidden = active;
    if (end) end.hidden = !active;
  }
  document.getElementById("deloadStart").onclick = function () {
    payload.deloadSince = Gym.dateKey();
    commit(); render(); updateFoot(); syncRestNext();
    setMsg("Deload week started — fewer sets, ~10% lighter." + saveResult(true));
    var e = document.getElementById("deloadEnd"); if (e && e.getClientRects().length) e.focus();
  };
  document.getElementById("deloadEnd").onclick = function () {
    payload.deloadSince = null;
    commit(); render(); updateFoot(); syncRestNext();
    setMsg("Deload week ended — normal targets restored." + saveResult(true));
    var s = document.getElementById("deloadStart"); if (s && s.getClientRects().length) s.focus();
  };
  /* Nov 26: split toggle (reconcile re-homes by id — DECISIONS.md). */
  /* v347: the split is a segmented control (DECISIONS.md). */
  function renderSplit() {
    var is4 = splitMode() === "4";
    var b3 = document.getElementById("split3Btn"), b4 = document.getElementById("split4Btn");
    if (b3) { b3.classList.toggle("on", !is4); b3.setAttribute("aria-pressed", String(!is4)); }
    if (b4) { b4.classList.toggle("on", is4); b4.setAttribute("aria-pressed", String(is4)); }
  }
  function setSplit(mode) {
    if (splitMode() === mode) {
      setMsg(mode === "4" ? "Already on the 4-day split." : "Already on the 3-day split.");
      return;
    }
    cancelPendingAdvance();
    resetEdit(); planMsg = ""; clearUndo();
    payload.split = mode;
    applySplit();
    payload = Gym.reconcile(payload, DAYS);
    rehomeSessionDay();
    if (!DAYS[cur]) cur = Gym.todayDay(splitMode());
    if (idx >= DAYS[cur].ex.length || idx < 0) idx = 0;
    var open = firstOpen(0);
    if (open >= 0) idx = open;
    view = "day";
    commit(); render(); updateFoot(); syncRestNext(); renderSplit();
    setMsg(mode === "4"
      ? "4-day split on — Upper/Lower ×2, Fri–Mon. Same lifts and loads, shorter days." + saveResult(true)
      : "3-day split on — Fri–Sun, as before. Loads and history kept." + saveResult(true));
  }
  document.getElementById("split3Btn").onclick = function () { setSplit("3"); };
  document.getElementById("split4Btn").onclick = function () { setSplit("4"); };
  var bwInput = document.getElementById("bwInput");
  bwInput.addEventListener("input", function () {
    if (saveBw(this.value)) setMsg("Bodyweight set to " + payload.bodyweight + " lb" + saveResult(true));
  });
  bwInput.addEventListener("change", function () {
    if (saveBw(this.value)) {
      render(); setMsg("Bodyweight set to " + payload.bodyweight + " lb" + saveResult(true));
    } else {
      /* still focused, so renderBw() would decline — restore in place */
      this.value = String(payload.bodyweight || 165);
      setMsg("Bodyweight must be 66–700 lb");
    }
  });
  document.getElementById("restoreSnapshot").onclick = function () {
    var stk = Gym.readSnapshotStack();
    /* v418: walk continues in one direction until its stack exhausts */
    var redoing = stk.nextDir === "redo" ? stk.redo.length > 0 : false;
    if (!redoing && !stk.undo.length && stk.redo.length > 0) redoing = true;
    var snap = redoing ? stk.redo[0] : (stk.undo.length ? stk.undo[0] : null);
    if (!snap || !snap.payload) { setMsg("No snapshot saved yet."); return; }
    var restored = Gym.migrate(JSON.stringify(snap.payload));
    if (!restored || restored.__future) { setMsg("Snapshot is not readable."); return; }
    resetEdit(); planMsg = ""; timerIdle("", "");
    /* N2: persist stack move before adopting; failure keeps prior stack. */
    var moved = { at: Date.now(), label: "pre-snapshot-restore", payload: payload };
    stk.lastMoved = redoing ? "redo" : "undo";
    if (redoing) { stk.redo.shift(); stk.undo.unshift(moved); } else { stk.undo.shift(); stk.redo.unshift(moved); }
    var snapOk = Gym.writeSnapshotStack(stk);
    adoptStoredStamp(); /* v389: user-intended replace wins over storage */
    applySplit(restored);
    payload = Gym.reconcile(restored, DAYS);
    Gym.rollSession(payload, Gym.todayDay(splitMode()), null, rollBank());
    rehomeSessionDay();
    cur = payload.cur; idx = payload.idx;
    if (!DAYS[cur]) cur = payload.active && payload.active.day ? payload.active.day : "fri";
    if (idx >= DAYS[cur].ex.length || idx < 0) idx = 0;
    clearUndo(); view = "day";
    render(); syncClock(); commit(); updateFoot();
    setMsg("Snapshot restored" + saveResult(snapOk));
  };

  /* save-bar action: corrupt/future→download; failed save→export. */
  saveBarAction.onclick = function () {
    if (saveFailed) { openModal(); return; }   /* "Export" — the write is failing, not the load */
    if (staleSaved) { reloadFromStorage(); return; }   /* v389: "Reload" — explicit consent */
    if (dataWarn === "salvaged") {
      /* the recovered payload lives in memory only — save it explicitly */
      persistNow();
      if (saveFailed || staleSaved) { setMsg("Couldn't save — export now"); }
      else { dataWarn = null; saveBarMsg = "Recovered log kept ✓"; syncSaveBar(); var ft = menuBtn.getClientRects().length ? menuBtn : document.getElementById("skipRest"); if (ft && ft.getClientRects().length) ft.focus(); }
    } else if (dataWarn === "corrupt") {
      downloadText(Gym.quarantineRaw() || "", "gym-quarantine-" + Gym.dateKey() + ".json", "application/json");
    } else if (dataWarn === "future") {
      downloadText(Gym.futureRaw() || "", "gym-future-" + Gym.dateKey() + ".json", "application/json");
    } else {
      openModal();
    }
  };
  saveBarDownload.onclick = function () {
    downloadText(Gym.quarantineRaw() || "", "gym-quarantine-" + Gym.dateKey() + ".json", "application/json");
  };

  /* v389: reload payload in place; consent or clean. */
  function reloadFromStorage() {
    resetEdit(); planMsg = ""; timerIdle("", "");
    var loaded = Gym.load();
    applySplit(loaded);
    payload = Gym.reconcile(loaded, DAYS);
    var loadErr = Gym.lastLoadError();
    if (loadErr && (loadErr.kind === "corrupt" || loadErr.kind === "future" || loadErr.kind === "salvaged")) dataWarn = loadErr.kind;
    else dataWarn = null;
    Gym.rollSession(payload, Gym.todayDay(splitMode()), null, rollBank());
    rehomeSessionDay();
    cur = payload.cur; idx = payload.idx;
    if (!DAYS[cur]) cur = payload.active && payload.active.day ? payload.active.day : "fri";
    if (idx >= DAYS[cur].ex.length || idx < 0) idx = 0;
    view = "day";
    lastSavedAt = payload.savedAt || 0; staleSaved = false;
    /* drop stranded save flags; keep saveFailed for local write failures */
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    saveDirty = false;
    clearUndo();
    render(); syncClock();
    scheduleDischarge();
    /* v392: render rebuilt tabs/list — land on the day tab. */
    var dt = document.querySelector('.daytab[data-day="' + cur + '"]');
    if (dt) dt.focus();
    if (!dataWarn) { saveBarMsg = "Updated in another tab ✓"; syncSaveBar(); }
  }
  /* storage events fire only cross-document: clean pages adopt, busy refuse. */
  window.addEventListener("storage", function (ev) {
    if (!ev || ev.key !== Gym.STORE) return;
    var incoming = Gym.savedAtOf(ev.newValue || "");
    if (incoming === null || incoming <= lastSavedAt) return;
    if (pageIsClean()) reloadFromStorage(); /* v397 */
  });

  /* -- boot -- */
  /* Home-Screen iOS under-reports height; pin shell to innerHeight. */
  function syncViewportHeight() {
    var h = window.innerHeight;
    var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      /** @type {any} */ (window.navigator).standalone === true;
    /* standalone paints full-screen; usable box is innerHeight — the gap. */
    var gap = 0;
    if (standalone && window.screen && window.screen.height > h && window.screen.height - h <= 200) {
      gap = window.screen.height - h;
      h = window.screen.height;
    }
    document.documentElement.style.setProperty("--app-h", h + "px");
    document.documentElement.style.setProperty("--app-b", gap + "px");
  }
  syncViewportHeight();
  window.addEventListener("resize", syncViewportHeight);
  window.addEventListener("orientationchange", syncViewportHeight);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", syncViewportHeight);
  initTheme();
  var loaded = Gym.load();
  applySplit(loaded);
  payload = Gym.reconcile(loaded, DAYS);
  var loadErr = Gym.lastLoadError();
  if (loadErr && (loadErr.kind === "corrupt" || loadErr.kind === "future" || loadErr.kind === "salvaged")) dataWarn = loadErr.kind;
  /* an earlier date's session banks; today starts fresh, loads kept */
  Gym.rollSession(payload, Gym.todayDay(splitMode()), null, rollBank());
  rehomeSessionDay();
  lastSavedAt = payload.savedAt || 0; /* v389: our stamp = the bytes we just read */
  cur = payload.cur; idx = payload.idx;
  if (!DAYS[cur]) cur = payload.active && payload.active.day ? payload.active.day : "fri";
  if (idx >= DAYS[cur].ex.length || idx < 0) idx = 0;
  sessBtn.title = "Workout timer — starts automatically on your first set";
  initNotify();
  clearRestNotifications();
  updateFoot();
  /* resume a clock that was running before the reload */
  if (payload.active && payload.active.runningSince) {
    sInt = setInterval(tickSession, 500);
    keepAwake();
  }
  renderSessionPill();
  var swReg = null;
  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    /* N3: capture control before any swap — a first install stays silent. */
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || !updateBar) return;
      pendingUpdate = true;
      if (updateBarText) updateBarText.textContent = "App updated — reload to use the new version."; /* v416 NIT-1 */
      updateBar.hidden = false; /* passive: never focus, never auto-reload */
    });
    navigator.serviceWorker.register("./sw.js").then(function (reg) {
      swReg = reg;
      /* a worker already waiting at boot (hadController guards installs) */
      if (hadController && reg && reg.waiting && updateBar) { pendingUpdate = true; if (updateBarText) updateBarText.textContent = "App updated — reload to use the new version."; updateBar.hidden = false; }
    }).catch(function () {});
  }
  document.getElementById("updateBarReload").onclick = function () {
    flushSave();
    if (saveFailed || staleSaved) { blockReloadCopy(); return; } /* say why — never a silent dead click */
    if (pageIsClean()) { pendingReload = true; location.reload(); return; }
    /* v415: busy → defer; the bar STAYS up (Later dismisses it). */
    pendingUpdate = true; pendingReload = true;
    if (updateBarText) updateBarText.textContent = "App updated — reload to use the new version."; /* v422 T1-2 */
    if (updateBar) updateBar.hidden = false;
  };
  document.getElementById("updateBarLater").onclick = function () {
    /* v416 NIT-2: Later cancels the intent; bar returns unarmed. */
    pendingReload = false;
    if (updateBar) updateBar.hidden = true;
  };
  render();
  if (dataWarn) syncSaveBar(); else commit();
})();
